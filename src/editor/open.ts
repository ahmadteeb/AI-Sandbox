import * as vscode from 'vscode';
import type { CancelToken } from '../docker/cli';
import type { Sandbox } from '../sandbox/types';
import type { Services } from '../ui/commands';

export async function openInEditor(_s: Services, sb: Sandbox): Promise<void> {
  vscode.window.showInformationMessage(`Open ${sb.config.name}: not implemented yet.`);
}

export async function prepareEditor(_s: Services, _sb: Sandbox, _log: (l: string) => void, _token?: CancelToken): Promise<{ skipped?: boolean; message?: string }> {
  return { skipped: true, message: 'Not implemented yet' };
}
