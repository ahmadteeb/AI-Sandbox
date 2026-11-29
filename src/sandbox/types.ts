export type SandboxMode = 'per-project' | 'shared';
export type NetworkMode = 'full' | 'none' | 'host';
export type UbuntuVersion = '24.04' | '22.04';
export type Toolchain =
  'node' | 'python' | 'go' | 'rust' | 'java' | 'dotnet' | 'php' | 'ruby' | 'flutter' | 'build-essential';

export const TOOLCHAINS: Toolchain[] = [
  'node',
  'python',
  'go',
  'rust',
  'java',
  'dotnet',
  'php',
  'ruby',
  'flutter',
  'build-essential',
];
export const UBUNTU_VERSIONS: UbuntuVersion[] = ['24.04', '22.04'];

/** id = publisher.name for extensions, catalog key for CLIs */
export interface AiToolRef {
  id: string;
  kind: 'extension' | 'cli';
}

export interface Resources {
  cpus: number;
  memoryGb: number;
  pids: number;
}

export interface SandboxConfig {
  id: string;
  name: string;
  mode: SandboxMode;
  folders: string[];
  ubuntu: UbuntuVersion;
  toolchains: Toolchain[];
  aiTools: AiToolRef[];
  extraAptPackages: string[];
  network: NetworkMode;
  resources: Resources;
  ports: number[];
  env: Record<string, string>;
  createdAt: string;
  /** Docker volume holding /home/dev. Set once a sandbox is renamed so logins stay with it; defaults to ai-sandbox-<name>-home. */
  homeVolume?: string;
  /** Opt-in: mount the host Docker socket (root-equivalent access to the host). Off by default. */
  dockerAccess?: boolean;
  schemaVersion: 1;
}

export type SandboxState = 'not-built' | 'building' | 'stopped' | 'starting' | 'running' | 'error';

export interface PortBinding {
  container: number;
  host: number;
}

export interface Sandbox {
  config: SandboxConfig;
  state: SandboxState;
  containerName: string;
  containerId?: string;
  image?: string;
  ports: PortBinding[];
  error?: string;
}

export const DEFAULT_RESOURCES: Resources = { cpus: 2, memoryGb: 4, pids: 512 };

/** A CLI AI tool resolved from the catalog, ready to be installed in the image. */
export interface CliInstall {
  key: string;
  install: string;
  /** apt packages the installer needs (installed in the root stage). */
  apt?: string[];
}

export const containerName = (name: string) => `ai-sandbox-${name}`;
export const homeVolume = (name: string) => `ai-sandbox-${name}-home`;
export const volumeOf = (c: { name: string; homeVolume?: string }) => c.homeVolume ?? homeVolume(c.name);
