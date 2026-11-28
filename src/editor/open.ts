import * as vscode from 'vscode';
import type { Services } from '../ui/commands';
import type { Sandbox } from '../sandbox/types';

export async function openInEditor(_s: Services, sb: Sandbox): Promise<void> {
  vscode.window.showInformationMessage(`Open ${sb.config.name}: not implemented yet.`);
}
