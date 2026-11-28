import * as vscode from 'vscode';
import type { OpenMode } from '../editor/detect';
import type { NetworkMode, Resources, UbuntuVersion } from '../sandbox/types';
import { DEFAULT_RESOURCES } from '../sandbox/types';

const cfg = () => vscode.workspace.getConfiguration('aiSandbox');

export const dockerPath = () => cfg().get<string>('dockerPath') || 'docker';
export const defaultUbuntu = () => cfg().get<UbuntuVersion>('defaultUbuntu', '24.04');
export const defaultNetwork = () => cfg().get<NetworkMode>('defaultNetwork', 'full');
export const defaultResources = (): Resources => ({
  ...DEFAULT_RESOURCES,
  ...cfg().get<Partial<Resources>>('defaultResources', {}),
});
export const openMode = () => cfg().get<OpenMode>('openMode', 'auto');
export const showUnsandboxedWarning = () => cfg().get<boolean>('showUnsandboxedWarning', true);
export const codeServerOpenIn = () =>
  cfg().get<'external' | 'simpleBrowser'>('codeServer.openIn', 'external');
