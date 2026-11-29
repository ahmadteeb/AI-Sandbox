import * as vscode from 'vscode';
import type { Sandbox } from '../sandbox/types';
import type { Services } from '../ui/commands';
import { extensionIds, openViaDevContainers, prepareDevContainers } from './devcontainers';

/** Microsoft's extension only works in Microsoft's VS Code; forks need an Open VSX provider. */
const providerFor = (registry: 'marketplace' | 'openvsx') =>
  registry === 'marketplace' ? 'ms-vscode-remote.remote-containers' : 'aergic.artizo-vscodium';

async function ensureRunning(s: Services, sb: Sandbox): Promise<Sandbox> {
  if (sb.state === 'running') return sb;
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `Starting sandbox ${sb.config.name}…` },
    () => s.manager.start(sb.config.id),
  );
  return (await s.manager.get(sb.config.id)) ?? sb;
}

/** "Open in Editor": attach a new window to the container through a Dev Containers extension. */
export async function openInEditor(s: Services, sb: Sandbox): Promise<void> {
  const editor = await s.state.refreshEditor();
  if (!editor.devContainers) {
    const id = providerFor(editor.registry);
    const pick = await vscode.window.showWarningMessage(
      `${editor.appName} needs a Dev Containers extension to open a sandbox. Install "${id}", reload, and try again.`,
      'Show extension',
      'Open Terminal',
    );
    if (pick === 'Show extension') await vscode.commands.executeCommand('workbench.extensions.search', id);
    else if (pick === 'Open Terminal') await vscode.commands.executeCommand('aiSandbox.openTerminal', sb);
    return;
  }
  sb = await ensureRunning(s, sb);
  void vscode.window.showInformationMessage(
    `Opening "${sb.config.name}" in a new window via ${editor.devContainers.extensionId}. AI extensions install inside the sandbox.`,
  );
  await openViaDevContainers(s.context, s.manager, editor, sb);
}

/** Wizard build step "Install editor extensions". */
export async function prepareEditor(
  s: Services,
  sb: Sandbox,
  log: (l: string) => void,
): Promise<{ skipped?: boolean; message?: string }> {
  if (!s.state.editor.devContainers)
    return {
      skipped: true,
      message: 'No Dev Containers extension installed — install one to open the sandbox',
    };
  const r = await prepareDevContainers(s.context, s.manager, s.state.editor, sb, log);
  const n = extensionIds(sb).length;
  if (!n) return { skipped: true, message: 'No editor extensions selected' };
  return {
    message: r.nameConfig
      ? `${n} extension(s) install automatically on first open`
      : 'Will install after the first open',
  };
}
