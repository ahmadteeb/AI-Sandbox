import * as os from 'node:os';
import { DaemonDown, DockerCli, DockerNotFound, PermissionDenied } from './cli';

export type DockerStatus =
  | { state: 'not-installed'; message: string }
  | { state: 'daemon-down'; clientVersion?: string; message: string }
  | { state: 'permission-denied'; clientVersion?: string; message: string; hint: string }
  | {
      state: 'ready';
      clientVersion: string;
      serverVersion: string;
      os: string;
      arch: string;
      cpus: number;
      memoryBytes: number;
      desktop: boolean;
    };

export interface HostInfo {
  platform: NodeJS.Platform;
  cpus: number;
  memoryBytes: number;
  uid?: number;
  gid?: number;
}

export function hostInfo(): HostInfo {
  const info = os.userInfo();
  return {
    platform: process.platform,
    cpus: os.cpus().length,
    memoryBytes: os.totalmem(),
    uid: process.platform === 'linux' ? info.uid : undefined,
    gid: process.platform === 'linux' ? info.gid : undefined,
  };
}

export const LINUX_GROUP_HINT =
  'Add your user to the "docker" group and log in again: sudo usermod -aG docker $USER && newgrp docker';

interface VersionJson {
  Client?: { Version?: string };
  Server?: { Version?: string; Os?: string; Arch?: string; Platform?: { Name?: string } } | null;
}
interface InfoJson {
  NCPU?: number;
  MemTotal?: number;
  OperatingSystem?: string;
}

export async function detectDocker(cli: DockerCli, platform = process.platform): Promise<DockerStatus> {
  let clientVersion: string | undefined;
  try {
    const r = await cli.run(['version', '--format', '{{json .}}'], { allowFailure: true });
    const v = safeJson<VersionJson>(r.stdout.trim().split('\n')[0] ?? '');
    clientVersion = v?.Client?.Version;
    if (r.code !== 0 || !v?.Server) {
      const s = r.stderr.toLowerCase();
      if (s.includes('permission denied'))
        return {
          state: 'permission-denied',
          clientVersion,
          message: 'Docker is installed but your user cannot access the daemon.',
          hint: platform === 'linux' ? LINUX_GROUP_HINT : 'Restart Docker Desktop.',
        };
      return {
        state: 'daemon-down',
        clientVersion,
        message: 'Docker is installed but the daemon is not running.',
      };
    }
    const info = (await cli.json<InfoJson>(['info']))[0] ?? {};
    return {
      state: 'ready',
      clientVersion: clientVersion ?? 'unknown',
      serverVersion: v.Server.Version ?? 'unknown',
      os: v.Server.Os ?? 'linux',
      arch: v.Server.Arch ?? 'unknown',
      cpus: info.NCPU ?? os.cpus().length,
      memoryBytes: info.MemTotal ?? os.totalmem(),
      desktop:
        /docker desktop/i.test(info.OperatingSystem ?? '') || /desktop/i.test(v.Server.Platform?.Name ?? ''),
    };
  } catch (e) {
    if (e instanceof DockerNotFound) return { state: 'not-installed', message: 'Docker CLI was not found.' };
    if (e instanceof PermissionDenied)
      return {
        state: 'permission-denied',
        clientVersion,
        message: e.message,
        hint: platform === 'linux' ? LINUX_GROUP_HINT : 'Restart Docker Desktop.',
      };
    if (e instanceof DaemonDown) return { state: 'daemon-down', clientVersion, message: e.message };
    throw e;
  }
}

function safeJson<T>(s: string): T | undefined {
  try {
    return JSON.parse(s) as T;
  } catch {
    return undefined;
  }
}

export const INSTALL_URLS: Record<string, string> = {
  linux: 'https://docs.docker.com/engine/install/',
  darwin: 'https://docs.docker.com/desktop/setup/install/mac-install/',
  win32: 'https://docs.docker.com/desktop/setup/install/windows-install/',
};
