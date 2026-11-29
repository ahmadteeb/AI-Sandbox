import * as os from 'node:os';
import * as vscode from 'vscode';
import { resolveClis } from './catalog/catalog';
import { DockerCli } from './docker/cli';
import { hostInfo } from './docker/detect';
import { resumePendingInstalls } from './editor/devcontainers';
import { registerResolver } from './editor/resolver';
import { checkForUpdates, scheduleUpdateCheck } from './update';
import { SandboxManager } from './sandbox/manager';
import { registerCommands } from './ui/commands';
import { output } from './ui/errors';
import { dockerPath } from './ui/settings';
import { AppState } from './ui/state';
import { currentSandboxName, StatusBar } from './ui/statusBar';
import { SandboxTree } from './ui/treeView';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const cli = new DockerCli(dockerPath);
  const state = new AppState(cli);
  await state.refreshEditor();
  const manager = new SandboxManager({
    cli,
    host: hostInfo(),
    homeDir: os.homedir(),
    resolveClis,
  });
  const tree = new SandboxTree(manager, state);
  const statusBar = new StatusBar(context);
  context.subscriptions.push(state, tree, statusBar, { dispose: () => manager.dispose() }, output());
  context.subscriptions.push(
    vscode.commands.registerCommand('aiSandbox.showOutput', () => output().show()),
    vscode.extensions.onDidChange(() => void state.refreshEditor()),
  );
  const services = { context, manager, state, tree, statusBar, log: (l: string) => output().appendLine(l) };
  scheduleUpdateCheck(context);
  context.subscriptions.push(
    vscode.commands.registerCommand('aiSandbox.checkForUpdates', () => checkForUpdates(context, true)),
  );
  registerResolver(services); // first: it may be called while a window is still connecting
  registerCommands(services);
  // During early activation (e.g. resolving a remote authority) the view is not registered yet; retry.
  const createView = (attempt = 0): void => {
    try {
      context.subscriptions.push(
        vscode.window.createTreeView('aiSandbox.sandboxes', {
          treeDataProvider: tree,
          showCollapseAll: true,
        }),
      );
    } catch (e) {
      if (attempt < 15) setTimeout(() => createView(attempt + 1), 1000);
      else output().appendLine(`Could not create the Sandboxes view: ${String(e)}`);
    }
  };
  createView();

  void state.refreshDocker().then((st) => {
    if (st.state !== 'ready') return;
    manager.watchEvents();
    void resumePendingInstalls(context, manager, state.editor, currentSandboxName()).catch((e) =>
      output().appendLine(String(e)),
    );
  });
  context.subscriptions.push(
    state.onDidChange(() => state.docker.state === 'ready' && manager.watchEvents()),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('aiSandbox.dockerPath')) void state.refreshDocker();
    }),
  );
}

export function deactivate(): void {}
