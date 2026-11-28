import * as vscode from 'vscode';
import type { SandboxConfig } from '../../sandbox/types';
import type { Services } from '../commands';

export interface WizardInit {
  folder?: string;
  edit?: SandboxConfig;
  duplicate?: SandboxConfig;
}

export class WizardPanel {
  static async show(_s: Services, _init: WizardInit = {}): Promise<void> {
    vscode.window.showInformationMessage('Wizard: not implemented yet.');
  }
}
