import type { RegistryKind } from '../catalog/catalog';

export type EditorKind = 'vscode' | 'cursor' | 'windsurf' | 'vscodium' | 'antigravity' | 'other';

/** Known Dev Containers–compatible providers. Other forks are detected by the attach command alone. */
export const DEV_CONTAINER_PROVIDERS: DevContainersProvider[] = [
  {
    extensionId: 'ms-vscode-remote.remote-containers',
    attachCommand: 'remote-containers.attachToRunningContainer',
  },
  { extensionId: 'anysphere.remote-containers', attachCommand: 'remote-containers.attachToRunningContainer' },
  // Open VSX provider for VSCodium/Code-OSS/Antigravity; resolves the `attached-container` authority.
  { extensionId: 'aergic.artizo-vscodium', attachCommand: 'artizo.attachToRunningContainer' },
];

export interface DevContainersProvider {
  extensionId: string;
  attachCommand: string;
}

/** Remote server folder in the container's home, per editor (used to install extensions after attach). */
export const SERVER_DIRS: Record<EditorKind, string> = {
  vscode: '.vscode-server',
  cursor: '.cursor-server',
  windsurf: '.windsurf-server',
  vscodium: '.vscodium-server',
  antigravity: '.antigravity-server',
  other: '.vscode-server',
};

export interface EditorEnv {
  appName: string;
  uriScheme: string;
  /** Installed extension ids (lowercase). */
  extensions: string[];
  commands: string[];
}

export interface EditorInfo {
  kind: EditorKind;
  appName: string;
  registry: RegistryKind;
  devContainers?: DevContainersProvider;
  serverDir: string;
}

export function editorKind(appName: string, uriScheme: string): EditorKind {
  const s = `${appName} ${uriScheme}`.toLowerCase();
  if (s.includes('cursor')) return 'cursor';
  if (s.includes('windsurf')) return 'windsurf';
  if (s.includes('vscodium') || s.includes('codium')) return 'vscodium';
  if (s.includes('antigravity')) return 'antigravity';
  if (/visual studio code|vscode/.test(s)) return 'vscode';
  return 'other';
}

/** Microsoft VS Code uses the Visual Studio Marketplace; every fork uses Open VSX. */
export function registryFor(appName: string): RegistryKind {
  return appName.includes('Visual Studio Code') ? 'marketplace' : 'openvsx';
}

export function detectEditor(env: EditorEnv): EditorInfo {
  const exts = env.extensions.map((e) => e.toLowerCase());
  // Microsoft's extension only works inside Microsoft's VS Code; in forks it installs but can't resolve attach URIs.
  const microsoft = env.appName.includes('Visual Studio Code');
  const provider = DEV_CONTAINER_PROVIDERS.find(
    (p) =>
      exts.includes(p.extensionId) && (microsoft || p.extensionId !== 'ms-vscode-remote.remote-containers'),
  );
  const kind = editorKind(env.appName, env.uriScheme);
  return {
    kind,
    appName: env.appName,
    registry: registryFor(env.appName),
    devContainers: provider,
    serverDir: SERVER_DIRS[kind],
  };
}

export type OpenMode = 'auto' | 'devcontainers' | 'code-server';

/** Which open mechanism to use, and why (shown to the user). */
export function chooseOpenMode(
  info: EditorInfo,
  setting: OpenMode,
): { mode: 'devcontainers' | 'code-server'; reason: string } {
  if (setting === 'code-server')
    return { mode: 'code-server', reason: 'the "aiSandbox.openMode" setting is "code-server"' };
  if (info.devContainers)
    return {
      mode: 'devcontainers',
      reason: `${info.devContainers.extensionId} was found${setting === 'devcontainers' ? ' (forced by setting)' : ''}`,
    };
  if (setting === 'devcontainers')
    return {
      mode: 'code-server',
      reason: 'openMode is "devcontainers" but no Dev Containers extension is installed',
    };
  return { mode: 'code-server', reason: 'no Dev Containers–compatible extension is installed' };
}

/** Decode the container name from a `vscode-remote://attached-container+<hex json>` authority. */
export function containerFromAuthority(authority: string): string | undefined {
  const m = /^attached-container\+([0-9a-f]+)$/i.exec(authority);
  if (!m) return undefined;
  try {
    const json = JSON.parse(Buffer.from(m[1], 'hex').toString('utf8')) as { containerName?: string };
    return json.containerName?.replace(/^\//, '');
  } catch {
    return undefined;
  }
}

export function sandboxNameFromContainer(container: string | undefined): string | undefined {
  return container?.startsWith('ai-sandbox-') ? container.slice('ai-sandbox-'.length) : undefined;
}
