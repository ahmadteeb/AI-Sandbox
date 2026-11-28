import * as vscode from 'vscode';
import type { CancelToken } from '../docker/cli';
import type { Sandbox } from '../sandbox/types';
import { rebuildWithProgress, type Services } from '../ui/commands';
import { codeServerOpenIn, openMode } from '../ui/settings';
import { CodeServerUnavailable, installCodeServerExtensions, openViaCodeServer } from './codeserver';
import { chooseOpenMode } from './detect';
import { extensionIds, openViaDevContainers, prepareDevContainers } from './devcontainers';

async function ensureRunning(s: Services, sb: Sandbox): Promise<Sandbox> {
  if (sb.state === 'running') return sb;
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `Starting sandbox ${sb.config.name}…` },
    () => s.manager.start(sb.config.id),
  );
  return (await s.manager.get(sb.config.id)) ?? sb;
}

/** "Open in Editor": Dev Containers attach when available, otherwise code-server. */
export async function openInEditor(s: Services, sb: Sandbox): Promise<void> {
  const editor = await s.state.refreshEditor();
  const { mode, reason } = chooseOpenMode(editor, openMode());
  sb = await ensureRunning(s, sb);
  vscode.window.setStatusBarMessage(
    `$(remote) Opening ${sb.config.name} with ${mode === 'devcontainers' ? 'Dev Containers' : 'code-server'}…`,
    5000,
  );
  if (mode === 'devcontainers') {
    void vscode.window.showInformationMessage(
      `Opening "${sb.config.name}" in a new window via Dev Containers (${reason}). AI extensions install inside the sandbox.`,
    );
    await openViaDevContainers(s.context, s.manager, editor, sb);
    return;
  }
  void vscode.window.showInformationMessage(
    `Opening "${sb.config.name}" with code-server because ${reason}. CLI agents also work in the sandbox terminal.`,
  );
  try {
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'Installing AI extensions in code-server…' },
      async () => {
        const failed = await installCodeServerExtensions(s.manager, sb, () => {});
        if (failed.length)
          void vscode.window.showWarningMessage(`Not available on Open VSX: ${failed.join(', ')}`);
      },
    );
    await openViaCodeServer(s.manager, s.context.secrets, sb, codeServerOpenIn());
  } catch (e) {
    if (!(e instanceof CodeServerUnavailable)) throw e;
    const actions = sb.config.network === 'none' ? ['Open Terminal'] : ['Rebuild', 'Open Terminal'];
    const pick = await vscode.window.showWarningMessage(e.message, ...actions);
    if (pick === 'Rebuild') {
      await rebuildWithProgress(s.manager, sb);
      const fresh = await s.manager.get(sb.config.id);
      if (fresh) await openViaCodeServer(s.manager, s.context.secrets, fresh, codeServerOpenIn());
    } else if (pick === 'Open Terminal') await vscode.commands.executeCommand('aiSandbox.openTerminal', sb);
  }
}

/** Wizard build step "Install editor extensions". */
export async function prepareEditor(
  s: Services,
  sb: Sandbox,
  log: (l: string) => void,
  token?: CancelToken,
): Promise<{ skipped?: boolean; message?: string }> {
  const ids = extensionIds(sb);
  const { mode } = chooseOpenMode(s.state.editor, openMode());
  if (mode === 'devcontainers') {
    const r = await prepareDevContainers(s.context, s.manager, s.state.editor, sb, log);
    if (!ids.length) return { skipped: true, message: 'No editor extensions selected' };
    return {
      message: r.nameConfig
        ? `${ids.length} extension(s) install automatically on first open`
        : 'Will install after the first open',
    };
  }
  if (!ids.length) return { skipped: true, message: 'No editor extensions selected' };
  const failed = await installCodeServerExtensions(s.manager, sb, log, token);
  if (failed.length) throw new Error(`Not installable in code-server (Open VSX): ${failed.join(', ')}`);
  return { message: `${ids.length} extension(s) installed in code-server` };
}
