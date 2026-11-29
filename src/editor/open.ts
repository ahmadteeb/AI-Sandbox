import * as vscode from 'vscode';
import type { Sandbox } from '../sandbox/types';
import type { Services } from '../ui/commands';
import { workspaceTargets } from '../sandbox/validate';
import { extensionIds, openViaDevContainers, prepareDevContainers, workspaceFile } from './devcontainers';
import { enableProposal, openWithResolver, product, proposalEnabled } from './resolver';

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

/** "Open in Editor": our own remote resolver when this editor allows it, else a Dev Containers extension. */
export async function openInEditor(s: Services, sb: Sandbox): Promise<void> {
  const editor = await s.state.refreshEditor();
  const builtIn = proposalEnabled.value;
  if (!builtIn && !editor.devContainers) return explainNoProvider(s, sb, editor.registry, editor.appName);
  if (
    !builtIn &&
    editor.registry === 'openvsx' &&
    (await offerBuiltIn(s, editor.appName, editor.devContainers!.extensionId))
  )
    return;
  sb = await ensureRunning(s, sb);
  if (builtIn) {
    // Only writes the shared-mode workspace file; no provider config.
    await prepareDevContainers(s.context, s.manager, { ...editor, devContainers: undefined }, sb);
    const shared = sb.config.mode === 'shared' || sb.config.folders.length > 1;
    await openWithResolver(
      sb.config.name,
      shared ? workspaceFile(sb).path : (workspaceTargets(sb.config.folders)[0] ?? '/workspaces'),
    );
    return;
  }
  void vscode.window.showInformationMessage(
    `Opening "${sb.config.name}" in a new window via ${editor.devContainers!.extensionId}. AI extensions install inside the sandbox.`,
  );
  await openViaDevContainers(s.context, s.manager, editor, sb);
}

async function explainNoProvider(
  s: Services,
  sb: Sandbox,
  registry: 'marketplace' | 'openvsx',
  appName: string,
): Promise<void> {
  const canEnable = registry === 'openvsx' && !!product().serverDownloadUrlTemplate;
  const id = providerFor(registry);
  const enable = 'Enable built-in connection';
  const pick = await vscode.window.showWarningMessage(
    canEnable
      ? `${appName} must allow AI Sandbox to use its remote-connection API before it can open a sandbox (no extra extension needed).`
      : `${appName} needs a Dev Containers extension to open a sandbox. Install "${id}", reload, and try again.`,
    ...(canEnable ? [enable] : ['Show extension']),
    'Open Terminal',
  );
  if (pick === enable) {
    if (await enableProposal(s.context.extension.id))
      void vscode.window.showInformationMessage(
        `Done. Quit ${appName} completely and reopen it, then run "Open in Editor" again.`,
      );
  } else if (pick === 'Show extension')
    await vscode.commands.executeCommand('workbench.extensions.search', id);
  else if (pick === 'Open Terminal') await vscode.commands.executeCommand('aiSandbox.openTerminal', sb);
}

/** Wizard build step "Install editor extensions". */
export async function prepareEditor(
  s: Services,
  sb: Sandbox,
  log: (l: string) => void,
): Promise<{ skipped?: boolean; message?: string }> {
  if (proposalEnabled.value) return { message: 'Extensions install on first open' };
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

const SKIP_KEY = 'aiSandbox.skipBuiltInOffer';

/** A provider exists but the built-in connection is not enabled: offer it once. Returns true when the open was handled. */
async function offerBuiltIn(s: Services, appName: string, provider: string): Promise<boolean> {
  if (!product().serverDownloadUrlTemplate || s.context.globalState.get(SKIP_KEY)) return false;
  const enable = 'Enable built-in connection';
  const keep = `Keep using ${provider}`;
  const pick = await vscode.window.showInformationMessage(
    `${appName} can connect to sandboxes without an extra extension. Enable AI Sandbox's built-in connection?`,
    enable,
    keep,
  );
  if (pick === enable) {
    await enableBuiltIn(s);
    return true;
  }
  if (pick === keep) await s.context.globalState.update(SKIP_KEY, true);
  return pick === undefined; // dismissed: do nothing this time
}

/** Command: add this extension to argv.json `enable-proposed-api` (after a modal confirm). */
export async function enableBuiltIn(s: Services): Promise<void> {
  if (!product().serverDownloadUrlTemplate) {
    void vscode.window.showWarningMessage(
      `${vscode.env.appName} does not publish a remote server, so the built-in connection is unavailable.`,
    );
    return;
  }
  if (await enableProposal(s.context.extension.id))
    void vscode.window.showInformationMessage(
      `Done. Quit ${vscode.env.appName} completely and reopen it, then run "Open in Editor" again.`,
    );
}
