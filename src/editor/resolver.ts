import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { Services } from '../ui/commands';
import {
  addProposedApi,
  authorityFor,
  AUTHORITY,
  ensureServer,
  installExtensions,
  nameFromAuthority,
  startProxy,
  startServer,
  type Product,
} from './remoteServer';

export const proposalEnabled = { value: false };
const proxies = new Map<string, { port: number; dispose(): void }>();

/** The editor's product.json; `aiSandbox.serverDownloadUrl` overrides the server download template (forks without one). */
export const product = (): Product => {
  const p = JSON.parse(fs.readFileSync(path.join(vscode.env.appRoot, 'product.json'), 'utf8')) as Product;
  const override = vscode.workspace.getConfiguration('aiSandbox').get<string>('serverDownloadUrl');
  return override ? { ...p, serverDownloadUrlTemplate: override } : p;
};

/** Register our own remote authority resolver. Throws inside VS Code unless `enable-proposed-api` lists this extension. */
export function registerResolver(s: Services): void {
  try {
    s.context.subscriptions.push(
      vscode.workspace.registerRemoteAuthorityResolver(AUTHORITY, {
        resolve: (authority) => resolve(s, authority),
      }),
      { dispose: () => proxies.forEach((p) => p.dispose()) },
    );
    proposalEnabled.value = true;
  } catch {
    proposalEnabled.value = false; // proposal not enabled for this extension (see enableProposal)
  }
}

async function resolve(s: Services, authority: string): Promise<vscode.ResolvedAuthority> {
  const name = nameFromAuthority(authority);
  if (!name) throw new Error(`Unknown sandbox authority "${authority}".`);
  return vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `Connecting to sandbox ${name}…` },
    async (progress) => {
      const say = (m: string) => progress.report({ message: m });
      const { manager } = s;
      let sb = await manager.get(name);
      if (!sb) throw new Error(`Sandbox "${name}" no longer exists.`);
      if (sb.state !== 'running') {
        say('starting the container');
        await manager.start(sb.config.id);
        sb = (await manager.get(name)) ?? sb;
      }
      const p = product();
      say('preparing the editor server');
      const cache = path.join(s.context.globalStorageUri.fsPath, 'server-cache');
      const { bin, node } = await ensureServer(manager, sb, p, cache, (l) => s.log(l));
      const ids = sb.config.aiTools.filter((t) => t.kind === 'extension').map((t) => t.id);
      if (ids.length) {
        say('installing AI extensions');
        const failed = await installExtensions(manager, sb, bin, ids, (l) => s.log(l));
        if (failed.length)
          void vscode.window.showWarningMessage(
            `Not installable here (not on this editor's registry?): ${failed.join(', ')}`,
          );
      }
      say('starting the editor server');
      const { token } = await startServer(manager, sb, bin);
      let proxy = proxies.get(name);
      if (!proxy) {
        proxy = await startProxy(manager.dockerPath, sb.containerName, node);
        proxies.set(name, proxy);
      }
      return new vscode.ResolvedAuthority('127.0.0.1', proxy.port, token);
    },
  );
}

/** Open a new window attached to the sandbox through our resolver. */
export async function openWithResolver(sbName: string, folderOrWorkspace: string): Promise<void> {
  await vscode.commands.executeCommand(
    'vscode.openFolder',
    vscode.Uri.parse(`vscode-remote://${authorityFor(sbName)}${folderOrWorkspace}`),
    { forceNewWindow: true },
  );
}

export const argvPath = () => path.join(os.homedir(), product().dataFolderName ?? '.vscode-oss', 'argv.json');

/** Ask, then add this extension to argv.json `enable-proposed-api`. Returns true when the file was changed. */
export async function enableProposal(extensionId: string): Promise<boolean> {
  const file = argvPath();
  const ok = await vscode.window.showWarningMessage(
    'AI Sandbox can connect to sandboxes by itself, but this editor must allow it to use the "resolvers" API.',
    {
      modal: true,
      detail: `This adds "${extensionId}" to "enable-proposed-api" in\n${file}\nand needs a full restart of ${vscode.env.appName}. Nothing else in the file is changed.`,
    },
    'Enable',
  );
  if (!ok) return false;
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (before) fs.copyFileSync(file, `${file}.ai-sandbox.bak`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, addProposedApi(before, extensionId));
  return true;
}
