import * as vscode from 'vscode';
import { AI_EXTENSION_IDS } from '../catalog/catalog';
import { containerFromAuthority, sandboxNameFromContainer } from '../editor/detect';
import { nameFromAuthority } from '../editor/remoteServer';
import { showUnsandboxedWarning } from './settings';

const DISMISS_KEY = 'aiSandbox.unsandboxedWarningDismissed';

/** Name of the sandbox this window is inside, if any. */
export function currentSandboxName(): string | undefined {
  if (process.env.AI_SANDBOX === '1' && process.env.AI_SANDBOX_NAME) return process.env.AI_SANDBOX_NAME;
  for (const f of vscode.workspace.workspaceFolders ?? []) {
    const name =
      nameFromAuthority(f.uri.authority) ?? sandboxNameFromContainer(containerFromAuthority(f.uri.authority));
    if (name) return name;
  }
  const wf = vscode.workspace.workspaceFile;
  return wf
    ? (nameFromAuthority(wf.authority) ?? sandboxNameFromContainer(containerFromAuthority(wf.authority)))
    : undefined;
}

/** AI extensions from the catalog that are active on the host. */
export function activeHostAiExtensions(): vscode.Extension<unknown>[] {
  if (vscode.env.remoteName) return [];
  return vscode.extensions.all.filter((e) => e.isActive && AI_EXTENSION_IDS.includes(e.id.toLowerCase()));
}

export class StatusBar implements vscode.Disposable {
  private readonly item = vscode.window.createStatusBarItem(
    'aiSandbox.status',
    vscode.StatusBarAlignment.Left,
    100,
  );
  private readonly subs: vscode.Disposable[] = [];
  private timer?: NodeJS.Timeout;

  constructor(private readonly ctx: vscode.ExtensionContext) {
    this.item.name = 'AI Sandbox';
    this.subs.push(
      vscode.extensions.onDidChange(() => this.update()),
      vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration('aiSandbox') && this.update()),
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.update()),
    );
    this.update();
    // Other extensions activate lazily; look again shortly after startup.
    this.timer = setTimeout(() => this.update(), 10_000);
  }

  update(): void {
    const inside = currentSandboxName();
    void vscode.commands.executeCommand('setContext', 'aiSandbox.insideSandbox', !!inside);
    if (inside) {
      this.item.text = `$(shield) Sandbox: ${inside}`;
      this.item.tooltip = new vscode.MarkdownString(
        `This window runs inside the AI Sandbox **${inside}**.\n\nClick to open its dashboard.`,
      );
      this.item.backgroundColor = undefined;
      this.item.command = {
        command: 'aiSandbox.openDashboard',
        title: 'Open Dashboard',
        arguments: [inside],
      };
      this.item.accessibilityInformation = { label: `Inside AI Sandbox ${inside}` };
      this.item.show();
      return;
    }
    const exts = activeHostAiExtensions();
    if (showUnsandboxedWarning() && exts.length && !this.ctx.workspaceState.get(DISMISS_KEY)) {
      this.item.text = '$(warning) AI not sandboxed';
      this.item.tooltip = `AI extensions running on your host: ${exts.map((e) => e.packageJSON.displayName ?? e.id).join(', ')}. Click for options.`;
      this.item.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
      this.item.command = 'aiSandbox.unsandboxedWarning';
      this.item.accessibilityInformation = { label: 'Warning: AI extensions are not sandboxed' };
      this.item.show();
      return;
    }
    this.item.hide();
  }

  async onWarningClicked(): Promise<'open' | undefined> {
    const open = 'Open in a Sandbox';
    const dismiss = "Don't show again for this workspace";
    const r = await vscode.window.showWarningMessage(
      'AI extensions are running on your host and can access your whole system. Open this project in an AI Sandbox instead?',
      open,
      dismiss,
    );
    if (r === dismiss) {
      await this.ctx.workspaceState.update(DISMISS_KEY, true);
      this.update();
    }
    return r === open ? 'open' : undefined;
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.item.dispose();
    this.subs.forEach((d) => d.dispose());
  }
}
