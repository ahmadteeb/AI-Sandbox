import * as vscode from 'vscode';
import type { SandboxManager } from '../sandbox/manager';
import { workspaceTargets } from '../sandbox/runArgs';
import type { Sandbox } from '../sandbox/types';
import { friendlyError } from './errors';
import { dockerPath } from './settings';

export function terminalOptions(s: Sandbox): vscode.TerminalOptions {
  return {
    name: `🛡 ${s.config.name}`,
    shellPath: dockerPath(),
    shellArgs: [
      'exec',
      '-it',
      '-u',
      'dev',
      '-w',
      workspaceTargets(s.config.folders)[0] ?? '/workspaces',
      s.containerName,
      'bash',
      '-l',
    ],
    iconPath: new vscode.ThemeIcon('shield'),
    color: new vscode.ThemeColor('terminal.ansiGreen'),
  };
}

async function ensureRunning(manager: SandboxManager, s: Sandbox): Promise<void> {
  if (s.state === 'running') return;
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `Starting sandbox ${s.config.name}…` },
    () => manager.start(s.config.id),
  );
}

export async function openTerminal(manager: SandboxManager, s: Sandbox): Promise<vscode.Terminal> {
  await ensureRunning(manager, s);
  const t = vscode.window.createTerminal(terminalOptions(s));
  t.show();
  return t;
}

export function registerTerminalProfile(
  manager: SandboxManager,
  pick: () => Promise<Sandbox | undefined>,
): vscode.Disposable {
  return vscode.window.registerTerminalProfileProvider('aiSandbox.terminal', {
    async provideTerminalProfile() {
      try {
        const s = await pick();
        if (!s) return undefined;
        await ensureRunning(manager, s);
        return new vscode.TerminalProfile(terminalOptions(s));
      } catch (e) {
        await friendlyError(e);
        return undefined;
      }
    },
  });
}
