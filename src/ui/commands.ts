import * as vscode from 'vscode';
import { INSTALL_URLS } from '../docker/detect';
import { enableBuiltIn, openInEditor } from '../editor/open';
import type { SandboxManager } from '../sandbox/manager';
import type { Sandbox } from '../sandbox/types';
import { friendlyError } from './errors';
import { validPort } from '../sandbox/validate';
import { editAiTools, editToolchains } from './editTools';
import { addProject, newProject } from './projects';
import type { AppState } from './state';
import type { StatusBar } from './statusBar';
import { openTerminal, registerTerminalProfile } from './terminal';
import type { Node, SandboxTree } from './treeView';
import { DashboardPanel } from './webviews/dashboardPanel';
import { WizardPanel } from './webviews/wizardPanel';

export interface Services {
  context: vscode.ExtensionContext;
  manager: SandboxManager;
  state: AppState;
  tree: SandboxTree;
  statusBar: StatusBar;
  log(line: string): void;
}

type Arg = Node | string | Sandbox | undefined;

export async function pickSandbox(
  manager: SandboxManager,
  filter?: (s: Sandbox) => boolean,
): Promise<Sandbox | undefined> {
  const all = (await manager.list()).filter(filter ?? (() => true));
  if (!all.length) {
    vscode.window.showInformationMessage('No matching sandboxes.', 'New Sandbox').then((r) => {
      if (r) void vscode.commands.executeCommand('aiSandbox.newSandbox');
    });
    return undefined;
  }
  if (all.length === 1) return all[0];
  const pick = await vscode.window.showQuickPick(
    all.map((s) => ({
      label: `$(vm) ${s.config.name}`,
      description: s.state,
      detail: s.config.folders.join(', '),
      s,
    })),
    { placeHolder: 'Select a sandbox' },
  );
  return pick?.s;
}

async function resolve(
  manager: SandboxManager,
  arg: Arg,
  filter?: (s: Sandbox) => boolean,
): Promise<Sandbox | undefined> {
  if (arg && typeof arg === 'object' && 'type' in arg && (arg.type === 'sandbox' || arg.type === 'group'))
    return arg.sandbox;
  if (arg && typeof arg === 'object' && 'config' in arg) return arg;
  if (typeof arg === 'string') return manager.get(arg);
  return pickSandbox(manager, filter);
}

/** Wrap a command so every failure becomes an actionable message. */
function guarded<A extends unknown[]>(fn: (...a: A) => Thenable<unknown>) {
  return async (...a: A) => {
    try {
      await fn(...a);
    } catch (e) {
      await friendlyError(e);
    }
  };
}

export function registerCommands(s: Services): void {
  const { context, manager, state, tree } = s;
  const reg = (id: string, fn: (...a: never[]) => Thenable<unknown>) =>
    context.subscriptions.push(vscode.commands.registerCommand(id, guarded(fn)));
  const withSandbox =
    (fn: (sb: Sandbox) => Thenable<unknown>, filter?: (s: Sandbox) => boolean) => async (arg?: Arg) => {
      const sb = await resolve(manager, arg, filter);
      if (sb) await fn(sb);
    };
  const progress = (title: string, fn: () => Thenable<unknown>) =>
    vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title }, fn);

  reg('aiSandbox.newSandbox', async (folder?: unknown) =>
    WizardPanel.show(s, { folder: folder instanceof vscode.Uri ? folder.fsPath : undefined }),
  );
  reg('aiSandbox.refresh', async () => {
    await state.refreshDocker();
    tree.refresh();
  });
  reg('aiSandbox.checkDocker', async () => {
    const st = await state.refreshDocker();
    tree.refresh();
    if (st.state === 'ready') vscode.window.showInformationMessage(`Docker ${st.serverVersion} is ready.`);
    else if (st.state === 'permission-denied') {
      const copy = await vscode.window.showWarningMessage(`${st.message} ${st.hint}`, 'Copy command');
      if (copy) await vscode.env.clipboard.writeText('sudo usermod -aG docker $USER && newgrp docker');
    } else vscode.window.showWarningMessage(st.message);
  });
  reg('aiSandbox.installDocker', async () =>
    vscode.env.openExternal(vscode.Uri.parse(INSTALL_URLS[process.platform] ?? INSTALL_URLS.linux)),
  );
  reg('aiSandbox.startDocker', async () => startDockerDaemon(s));
  reg('aiSandbox.openSettings', async () =>
    vscode.commands.executeCommand('workbench.action.openSettings', '@ext:ahmadteeb.ai-sandbox'),
  );
  reg('aiSandbox.openWalkthrough', async () =>
    vscode.commands.executeCommand(
      'workbench.action.openWalkthrough',
      'ahmadteeb.ai-sandbox#aiSandbox.getStarted',
      false,
    ),
  );

  reg(
    'aiSandbox.addPort',
    withSandbox(async (sb) => {
      if (sb.config.network !== 'full') {
        void vscode.window.showInformationMessage(
          sb.config.network === 'host'
            ? 'With the host network no ports need opening: everything in the sandbox is already on your machine’s ports.'
            : 'This sandbox has no network. Edit it and choose Full to forward ports.',
        );
        return;
      }
      const v = await vscode.window.showInputBox({
        title: `Forward a port from ${sb.config.name}`,
        prompt: 'Container port (published on 127.0.0.1 only)',
        validateInput: (x) => (validPort(Number(x)) ? undefined : 'Enter a port between 1 and 65535.'),
      });
      if (!v) return;
      const port = Number(v);
      if (sb.config.ports.includes(port))
        return void vscode.window.showInformationMessage(`Port ${port} is already forwarded.`);
      const ok = await vscode.window.showWarningMessage(
        `Forward port ${port}? The container is recreated.`,
        {
          modal: true,
          detail:
            'Open editor windows attached to this sandbox will disconnect. Your projects and logins are kept.',
        },
        'Forward port',
      );
      if (ok)
        await rebuildWithProgress(manager, sb, {
          ...sb.config,
          ports: [...sb.config.ports, port].sort((a, b) => a - b),
        });
    }),
  );
  reg(
    'aiSandbox.editToolchains',
    withSandbox((sb) => editToolchains(s, sb)),
  );
  reg(
    'aiSandbox.editTools',
    withSandbox((sb) => editAiTools(s, sb)),
  );
  reg('aiSandbox.enableBuiltInConnection', async () => enableBuiltIn(s));
  reg(
    'aiSandbox.newProject',
    withSandbox(async (sb) => {
      const name = await newProject(sb);
      if (name) await openInEditor(s, sb, name);
    }),
  );
  reg(
    'aiSandbox.addProject',
    withSandbox(async (sb) => {
      const name = await addProject(sb);
      if (name) await openInEditor(s, sb, name);
    }),
  );
  reg('aiSandbox.openProject', async (id: string, name: string) => {
    const sb = await manager.get(id);
    if (sb) await openInEditor(s, sb, name);
  });
  reg(
    'aiSandbox.openInEditor',
    withSandbox((sb) => openInEditor(s, sb)),
  );
  reg(
    'aiSandbox.openTerminal',
    withSandbox((sb) => openTerminal(manager, sb)),
  );
  reg(
    'aiSandbox.openDashboard',
    withSandbox(async (sb) => DashboardPanel.show(s, sb.config.id)),
  );
  reg(
    'aiSandbox.start',
    withSandbox(
      (sb) => progress(`Starting ${sb.config.name}…`, () => manager.start(sb.config.id)),
      (x) => x.state === 'stopped',
    ),
  );
  reg(
    'aiSandbox.stop',
    withSandbox(
      (sb) => progress(`Stopping ${sb.config.name}…`, () => manager.stop(sb.config.id)),
      (x) => x.state === 'running',
    ),
  );
  reg(
    'aiSandbox.restart',
    withSandbox((sb) => progress(`Restarting ${sb.config.name}…`, () => manager.restart(sb.config.id))),
  );
  reg(
    'aiSandbox.rebuild',
    withSandbox((sb) => rebuildWithProgress(manager, sb)),
  );
  reg(
    'aiSandbox.edit',
    withSandbox(async (sb) => WizardPanel.show(s, { edit: sb.config })),
  );
  reg(
    'aiSandbox.duplicate',
    withSandbox(async (sb) => WizardPanel.show(s, { duplicate: sb.config })),
  );
  reg(
    'aiSandbox.copyDockerCommand',
    withSandbox(async (sb) => {
      await vscode.env.clipboard.writeText(manager.createCommandPreview(sb.config));
      vscode.window.setStatusBarMessage('$(check) docker command copied', 3000);
    }),
  );
  reg(
    'aiSandbox.showLogs',
    withSandbox((sb) => showLogs(s, sb)),
  );
  reg(
    'aiSandbox.delete',
    withSandbox((sb) => deleteSandbox(manager, sb)),
  );
  reg('aiSandbox.unsandboxedWarning', async () => {
    if ((await s.statusBar.onWarningClicked()) !== 'open') return;
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const existing = folder
      ? (await manager.list()).find((x) => x.config.folders.includes(folder))
      : undefined;
    if (existing) await openInEditor(s, existing);
    else await WizardPanel.show(s, { folder });
  });

  context.subscriptions.push(registerTerminalProfile(manager, () => pickSandbox(manager)));
}

export async function rebuildWithProgress(
  manager: SandboxManager,
  sb: Sandbox,
  config = sb.config,
): Promise<void> {
  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `Rebuilding ${sb.config.name}`,
      cancellable: true,
    },
    (p, token) =>
      manager.rebuild(
        sb.config.id,
        config,
        { onStep: (step, st) => st === 'running' && p.report({ message: step }) },
        token,
      ),
  );
  vscode.window.showInformationMessage(
    `Sandbox ${sb.config.name} was rebuilt. Your home volume (logins, history) was kept.`,
  );
}

async function deleteSandbox(manager: SandboxManager, sb: Sandbox): Promise<void> {
  const del = 'Delete';
  const delAll = 'Delete + home volume';
  const r = await vscode.window.showWarningMessage(
    `Delete sandbox "${sb.config.name}"?`,
    {
      modal: true,
      detail:
        'The container is removed; your project files on the host are not touched.\n\n"Delete + home volume" also erases AI logins, shell history and caches stored in the sandbox.',
    },
    del,
    delAll,
  );
  if (!r) return;
  await manager.remove(sb.config.id, { volume: r === delAll });
}

const logChannels = new Map<string, vscode.OutputChannel>();
async function showLogs(s: Services, sb: Sandbox): Promise<void> {
  let ch = logChannels.get(sb.config.name);
  if (!ch) {
    ch = vscode.window.createOutputChannel(`AI Sandbox: ${sb.config.name}`);
    logChannels.set(sb.config.name, ch);
    s.context.subscriptions.push(ch);
  }
  ch.clear();
  ch.show(true);
  const out = ch;
  await s.manager.logs(sb.config.id, (l) => out.appendLine(l), { tail: 1000 });
}

async function startDockerDaemon(s: Services): Promise<void> {
  if (process.platform === 'linux') {
    const cmd = 'sudo systemctl start docker';
    const r = await vscode.window.showInformationMessage(
      `Start the Docker daemon from a terminal: ${cmd}`,
      'Copy command',
      'Check again',
    );
    if (r === 'Copy command') await vscode.env.clipboard.writeText(cmd);
    if (r === 'Check again') await vscode.commands.executeCommand('aiSandbox.checkDocker');
    return;
  }
  const { spawn } = await import('node:child_process');
  const child =
    process.platform === 'darwin'
      ? spawn('open', ['-a', 'Docker'], { detached: true, stdio: 'ignore' })
      : spawn('cmd', ['/c', 'start', '', 'C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe'], {
          detached: true,
          stdio: 'ignore',
        });
  child.on('error', () =>
    vscode.window.showErrorMessage('Could not start Docker Desktop automatically. Please start it manually.'),
  );
  child.unref();
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'Starting Docker Desktop…', cancellable: true },
    async (_p, token) => {
      for (let i = 0; i < 60 && !token.isCancellationRequested; i++) {
        if ((await s.state.refreshDocker()).state === 'ready') return;
        await new Promise((r) => setTimeout(r, 2000));
      }
    },
  );
  s.tree.refresh();
}
