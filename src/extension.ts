import * as os from 'node:os';
import * as vscode from 'vscode';
import { resolveClis } from './catalog/catalog';
import { DockerCli } from './docker/cli';
import { hostInfo } from './docker/detect';
import { chooseOpenMode } from './editor/detect';
import { resumePendingInstalls } from './editor/devcontainers';
import { SandboxManager } from './sandbox/manager';
import { registerCommands } from './ui/commands';
import { output } from './ui/errors';
import { dockerPath, openMode } from './ui/settings';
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
    needsCodeServer: () => chooseOpenMode(state.editor, openMode()).mode === 'code-server',
  });
  const tree = new SandboxTree(manager, state);
  const statusBar = new StatusBar(context);
  const view = vscode.window.createTreeView('aiSandbox.sandboxes', {
    treeDataProvider: tree,
    showCollapseAll: true,
  });
  context.subscriptions.push(state, tree, statusBar, view, { dispose: () => manager.dispose() }, output());
  context.subscriptions.push(
    vscode.commands.registerCommand('aiSandbox.showOutput', () => output().show()),
    vscode.extensions.onDidChange(() => void state.refreshEditor()),
  );
  registerCommands({ context, manager, state, tree, statusBar });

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
