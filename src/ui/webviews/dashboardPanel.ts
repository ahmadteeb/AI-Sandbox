import * as vscode from 'vscode';
import type { Services } from '../commands';

export class DashboardPanel {
  static async show(_s: Services, id: string): Promise<void> {
    vscode.window.showInformationMessage(`Dashboard ${id}: not implemented yet.`);
  }
}
