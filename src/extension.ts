import * as vscode from 'vscode';

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('aiSandbox.hello', () => vscode.window.showInformationMessage('AI Sandbox')),
  );
}

export function deactivate(): void {}
