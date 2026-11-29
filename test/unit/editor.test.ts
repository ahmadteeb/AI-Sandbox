import { describe, expect, it } from 'vitest';
import {
  artizoConfigFiles,
  attachedContainerAuthority,
  nameConfig,
  nameConfigFile,
  workspaceFile,
} from '../../src/editor/devcontainers';
import {
  containerFromAuthority,
  detectEditor,
  editorKind,
  registryFor,
  sandboxNameFromContainer,
} from '../../src/editor/detect';
import { newConfig } from '../../src/sandbox/manager';
import type { Sandbox } from '../../src/sandbox/types';

const MS = 'ms-vscode-remote.remote-containers';
const ATTACH = 'remote-containers.attachToRunningContainer';

describe('editor detection table', () => {
  it.each([
    ['Visual Studio Code', 'vscode', 'vscode', 'marketplace'],
    ['Visual Studio Code - Insiders', 'vscode-insiders', 'vscode', 'marketplace'],
    ['Cursor', 'cursor', 'cursor', 'openvsx'],
    ['Windsurf', 'windsurf', 'windsurf', 'openvsx'],
    ['VSCodium', 'vscodium', 'vscodium', 'openvsx'],
    ['Antigravity', 'antigravity', 'antigravity', 'openvsx'],
    ['Code - OSS', 'code-oss', 'other', 'openvsx'],
  ])('%s → %s / %s', (appName, scheme, kind, registry) => {
    expect(editorKind(appName, scheme)).toBe(kind);
    expect(registryFor(appName)).toBe(registry);
  });

  it('finds the Microsoft provider by extension + command', () => {
    const info = detectEditor({
      appName: 'Visual Studio Code',
      uriScheme: 'vscode',
      extensions: [MS],
      commands: [ATTACH],
    });
    expect(info.devContainers?.extensionId).toBe(MS);
    expect(info.serverDir).toBe('.vscode-server');
  });

  it('finds the Cursor provider', () => {
    const info = detectEditor({
      appName: 'Cursor',
      uriScheme: 'cursor',
      extensions: ['Anysphere.Remote-Containers'],
      commands: [ATTACH],
    });
    expect(info.devContainers?.extensionId).toBe('anysphere.remote-containers');
    expect(info.serverDir).toBe('.cursor-server');
  });

  it('ignores an attach command without a known provider extension', () => {
    const info = detectEditor({
      appName: 'Antigravity',
      uriScheme: 'antigravity',
      extensions: [],
      commands: [ATTACH],
    });
    expect(info.devContainers).toBeUndefined();
  });

  it("ignores Microsoft's extension in forks (it cannot resolve attach URIs there)", () => {
    const info = detectEditor({
      appName: 'VSCodium',
      uriScheme: 'vscodium',
      extensions: [MS],
      commands: [ATTACH],
    });
    expect(info.devContainers).toBeUndefined();
  });

  it('finds Artizo in VSCodium', () => {
    const info = detectEditor({
      appName: 'VSCodium',
      uriScheme: 'vscodium',
      extensions: ['aergic.artizo-vscodium'],
      commands: ['artizo.attachToRunningContainer'],
    });
    expect(info.devContainers?.extensionId).toBe('aergic.artizo-vscodium');
  });

  it('no provider in a fork → undefined; Microsoft VS Code with its extension → found', () => {
    const none = detectEditor({ appName: 'VSCodium', uriScheme: 'vscodium', extensions: [], commands: [] });
    const has = detectEditor({
      appName: 'Visual Studio Code',
      uriScheme: 'vscode',
      extensions: [MS],
      commands: [ATTACH],
    });
    expect(none.devContainers).toBeUndefined();
    expect(has.devContainers?.extensionId).toBe(MS);
  });
});

describe('attach helpers', () => {
  const sb = (folders: string[], mode: 'per-project' | 'shared' = 'per-project'): Sandbox => ({
    config: newConfig({
      name: 'demo',
      folders,
      mode,
      aiTools: [
        { id: 'anthropic.claude-code', kind: 'extension' },
        { id: 'aider', kind: 'cli' },
      ],
    }),
    state: 'running',
    containerName: 'ai-sandbox-demo',
    ports: [],
  });

  it('authority round-trips', () => {
    const a = attachedContainerAuthority('ai-sandbox-demo');
    expect(a).toMatch(/^attached-container\+[0-9a-f]+$/);
    expect(containerFromAuthority(a)).toBe('ai-sandbox-demo');
    expect(sandboxNameFromContainer(containerFromAuthority(a))).toBe('demo');
    expect(containerFromAuthority('ssh-remote+host')).toBeUndefined();
  });

  it('nameConfigs path is a sibling of our global storage', () => {
    expect(
      nameConfigFile('/u/.config/Code/User/globalStorage/ahmadteeb.ai-sandbox', MS, 'ai-sandbox-demo'),
    ).toBe(`/u/.config/Code/User/globalStorage/${MS}/nameConfigs/ai-sandbox-demo.json`);
  });

  it('nameConfig lists only extensions, as dev, first folder', () => {
    expect(nameConfig(sb(['/p/app']))).toEqual({
      workspaceFolder: '/workspaces/app',
      remoteUser: 'dev',
      extensions: ['anthropic.claude-code'],
    });
  });

  it('artizo attach config is keyed by container name, with and without the leading slash', () => {
    const files = artizoConfigFiles(sb(['/p/app']));
    expect(files.map((f) => f.file.split('/').pop())).toEqual([
      'ai-sandbox-demo.json',
      '_ai-sandbox-demo.json',
    ]);
    expect(files[0].data).toEqual({
      containerName: 'ai-sandbox-demo',
      workspaceFolder: '/workspaces/app',
      remoteUser: 'dev',
      extensions: ['anthropic.claude-code'],
    });
  });

  it('shared-mode workspace file lists every folder and lives in the home volume', () => {
    const wf = workspaceFile(sb(['/p/a', '/q/b'], 'shared'));
    expect(wf.path).toBe('/home/dev/.ai-sandbox/demo.code-workspace');
    expect(JSON.parse(wf.content).folders).toEqual([{ path: '/workspaces/a' }, { path: '/workspaces/b' }]);
  });
});
