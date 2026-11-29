import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { CancelToken } from '../docker/cli';
import type { SandboxManager } from '../sandbox/manager';
import { workspaceTargets } from '../sandbox/runArgs';
import type { Sandbox } from '../sandbox/types';
import type { EditorInfo } from './detect';

export const WORKSPACE_DIR = '/home/dev/.ai-sandbox';
const PENDING_KEY = 'aiSandbox.pendingExtensionInstalls';

/** `attached-container+<hex of {"containerName":"/ai-sandbox-x"}>` */
export function attachedContainerAuthority(containerName: string): string {
  return `attached-container+${Buffer.from(JSON.stringify({ containerName: `/${containerName}` }), 'utf8').toString('hex')}`;
}

/** The Dev Containers extension reads per-container settings from <its globalStorage>/nameConfigs/<container>.json. */
export function nameConfigFile(
  ourGlobalStorage: string,
  providerExtensionId: string,
  containerName: string,
): string {
  return path.join(
    path.dirname(ourGlobalStorage),
    providerExtensionId.toLowerCase(),
    'nameConfigs',
    `${containerName}.json`,
  );
}

/** Artizo keys its attach config by container name, with non-alphanumerics replaced by "_" (Docker may report the name with a leading "/"). */
export function artizoConfigFiles(sb: Sandbox, folder?: string) {
  const dir = path.join(os.homedir(), '.config', 'artizo', 'attachConfigs');
  const { workspaceFolder, remoteUser, extensions } = nameConfig(sb, folder);
  return [sb.containerName, `/${sb.containerName}`].map((n) => ({
    file: path.join(dir, `${n.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`),
    data: { containerName: n.replace(/^\//, ''), workspaceFolder, remoteUser, extensions },
  }));
}

export function extensionIds(sb: Sandbox): string[] {
  return sb.config.aiTools.filter((t) => t.kind === 'extension').map((t) => t.id);
}

/** Container path of a project inside the sandbox's projects folder. */
export function projectPath(sb: Sandbox, project: string): string {
  return `${workspaceTargets(sb.config.folders)[0] ?? '/workspaces'}/${project}`;
}

export function nameConfig(sb: Sandbox, folder?: string) {
  return {
    workspaceFolder: folder ?? workspaceTargets(sb.config.folders)[0] ?? '/workspaces',
    remoteUser: 'dev',
    extensions: extensionIds(sb),
  };
}

export function workspaceFile(sb: Sandbox): { path: string; content: string } {
  const folders = workspaceTargets(sb.config.folders).map((p) => ({ path: p }));
  return {
    path: `${WORKSPACE_DIR}/${sb.config.name}.code-workspace`,
    content:
      JSON.stringify(
        { folders, settings: { 'window.title': `🛡 ${sb.config.name} — \${activeEditorShort}` } },
        null,
        2,
      ) + '\n',
  };
}

/** Write the nameConfigs file (and the shared-mode workspace file). Returns false when the path can't be written. */
export async function prepareDevContainers(
  context: vscode.ExtensionContext,
  manager: SandboxManager,
  editor: EditorInfo,
  sb: Sandbox,
  log: (l: string) => void = () => {},
  folder?: string,
): Promise<{ nameConfig: boolean }> {
  if (sb.config.mode === 'shared' || sb.config.folders.length > 1) {
    const wf = workspaceFile(sb);
    await manager.exec(sb.config.id, ['sh', '-c', `mkdir -p ${WORKSPACE_DIR} && cat > '${wf.path}'`], {
      input: wf.content,
    });
    log(`Wrote workspace file ${wf.path}`);
  }
  const provider = editor.devContainers;
  if (!provider) return { nameConfig: false };
  const files =
    provider.style === 'artizo'
      ? artizoConfigFiles(sb, folder)
      : [
          {
            file: nameConfigFile(context.globalStorageUri.fsPath, provider.extensionId, sb.containerName),
            data: nameConfig(sb, folder),
          },
        ];
  try {
    for (const { file, data } of files) {
      await vscode.workspace.fs.createDirectory(vscode.Uri.file(path.dirname(file)));
      await vscode.workspace.fs.writeFile(vscode.Uri.file(file), Buffer.from(JSON.stringify(data, null, 2)));
      log(`Wrote ${file}`);
    }
    return { nameConfig: true };
  } catch (e) {
    log(
      `Could not write Dev Containers config (${(e as Error).message}); extensions will be installed after attach instead.`,
    );
    await rememberPendingInstall(context, sb);
    return { nameConfig: false };
  }
}

export async function rememberPendingInstall(context: vscode.ExtensionContext, sb: Sandbox): Promise<void> {
  const ids = extensionIds(sb);
  if (!ids.length) return;
  const pending = context.globalState.get<Record<string, string[]>>(PENDING_KEY, {});
  await context.globalState.update(PENDING_KEY, { ...pending, [sb.config.name]: ids });
}

/** Open the sandbox in a new window via the Dev Containers attach URI. */
export async function openViaDevContainers(
  context: vscode.ExtensionContext,
  manager: SandboxManager,
  editor: EditorInfo,
  sb: Sandbox,
  folder?: string,
): Promise<void> {
  await prepareDevContainers(context, manager, editor, sb, undefined, folder);
  if (editor.devContainers?.style === 'artizo') {
    // shortcut: Artizo opens the first folder only (no .code-workspace), upgrade if multi-root attach is needed.
    await vscode.commands.executeCommand(editor.devContainers.attachCommand, sb.containerName, true);
    return;
  }
  const authority = attachedContainerAuthority(sb.containerName);
  const shared = sb.config.mode === 'shared' || sb.config.folders.length > 1;
  const target =
    folder ?? (shared ? workspaceFile(sb).path : (workspaceTargets(sb.config.folders)[0] ?? '/workspaces'));
  const uri = vscode.Uri.parse(`vscode-remote://${authority}${target}`);
  await vscode.commands.executeCommand('vscode.openFolder', uri, { forceNewWindow: true });
}

/**
 * Fallback install (§5 step 4): run the editor's remote server CLI inside the container.
 * Waits until the server has been installed by the attach.
 */
export async function installViaServerCli(
  manager: SandboxManager,
  sb: Sandbox,
  serverDir: string,
  ids: string[],
  log: (l: string) => void,
  token?: CancelToken,
  waitMs = 120_000,
): Promise<{ installed: string[]; failed: string[] }> {
  const find = `ls -1d $HOME/${serverDir}/bin/*/bin/*-server $HOME/${serverDir}/bin/*/bin/code-server 2>/dev/null | head -n1`;
  let cli = '';
  for (const start = Date.now(); !cli && Date.now() - start < waitMs && !token?.isCancellationRequested;) {
    cli = (await manager.exec(sb.config.id, ['sh', '-c', find], { allowFailure: true })).stdout.trim();
    if (!cli) await new Promise((r) => setTimeout(r, 3000));
  }
  if (!cli)
    throw new Error(`Remote server not found in ~/${serverDir} — open the sandbox in the editor first.`);
  const installed: string[] = [];
  const failed: string[] = [];
  for (const id of ids) {
    const r = await manager.exec(sb.config.id, [cli, '--install-extension', id], {
      allowFailure: true,
      token,
    });
    log(r.stdout.trim() || r.stderr.trim());
    (r.code === 0 ? installed : failed).push(id);
  }
  return { installed, failed };
}

/** Called on activation: finish extension installs that couldn't be configured before attach. */
export async function resumePendingInstalls(
  context: vscode.ExtensionContext,
  manager: SandboxManager,
  editor: EditorInfo,
  insideName: string | undefined,
): Promise<void> {
  if (!insideName) return;
  const pending = context.globalState.get<Record<string, string[]>>(PENDING_KEY, {});
  const ids = pending[insideName];
  if (!ids?.length) return;
  const sb = await manager.get(insideName);
  if (!sb) return;
  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `Installing AI extensions in sandbox ${insideName}…`,
    },
    async () => {
      const r = await installViaServerCli(manager, sb, editor.serverDir, ids, () => {});
      const rest = { ...pending };
      delete rest[insideName];
      await context.globalState.update(PENDING_KEY, rest);
      if (r.failed.length)
        vscode.window.showWarningMessage(
          `Could not install: ${r.failed.join(', ')}. Install them from the Extensions view (they install inside the sandbox).`,
        );
      else
        vscode.window
          .showInformationMessage(
            `Installed ${r.installed.length} extension(s) in the sandbox. Reload the window to activate them.`,
            'Reload',
          )
          .then((x) => x && vscode.commands.executeCommand('workbench.action.reloadWindow'));
    },
  );
}
