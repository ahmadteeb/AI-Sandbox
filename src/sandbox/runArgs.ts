import * as path from 'node:path';
import { labelArgs, labelsFor } from './labels';
import type { PortBinding, SandboxConfig } from './types';
import { workspaceTargets } from './validate';
import { containerName, volumeOf } from './types';

/** Host paths that must never be mounted (relative to the host home). */
export const FORBIDDEN_HOME_DIRS = ['.ssh', '.aws', '.gnupg', '.config', '.gitconfig', '.docker', '.kube'];

export { workspaceTargets } from './validate';

function norm(p: string, win: boolean): string {
  const n = (win ? path.win32 : path.posix).resolve(p).replace(/[\\/]+$/, '');
  return win ? n.toLowerCase() : n;
}

/** Returns an error message when a host folder is not allowed to be mounted. */
export function validateFolder(
  folder: string,
  homeDir: string,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const win = platform === 'win32';
  const p = path[win ? 'win32' : 'posix'];
  if (!p.isAbsolute(folder)) return 'Folder must be an absolute path.';
  // --mount values are CSV: a comma or quote would split the value or inject mount options.
  if (/[,"\n]/.test(folder))
    return 'Folder paths containing commas, quotes or newlines are not supported — rename the folder.';
  const f = norm(folder, win);
  const home = norm(homeDir, win);
  const root = norm(p.parse(f).root, win);
  if (f === root || f === '') return 'Mounting the filesystem root is not allowed.';
  if (f === home) return 'Mounting your whole home folder is not allowed — choose a project folder.';
  if (home.startsWith(f + p.sep)) return 'This folder contains your home folder — choose a project folder.';
  for (const d of FORBIDDEN_HOME_DIRS) {
    const bad = norm(p.join(home, d), win);
    if (f === bad || f.startsWith(bad + p.sep)) return `Mounting ${d} is not allowed (it holds credentials).`;
  }
  if (/(^|[\\/])docker\.sock$/.test(f) || f === '/var/run' || f.startsWith('/var/run/'))
    return 'Mounting runtime/socket paths is not allowed.';
  return undefined;
}

export interface RunArgsInput {
  config: SandboxConfig;
  image: string;
  ports: PortBinding[];
  /** Required when config.dockerAccess is on. */
  dockerSocket?: { path: string; gid?: number };
}

/** `docker create` arguments. All security defaults are hard-coded here and are not configurable. */
export function createArgs({ config, image, ports, dockerSocket }: RunArgsInput): string[] {
  const c = config;
  const args = [
    'create',
    '--name',
    containerName(c.name),
    '--hostname',
    c.name,
    ...labelArgs(labelsFor(c)),
    '--user',
    'dev',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--init',
    `--cpus=${c.resources.cpus}`,
    `--memory=${c.resources.memoryGb}g`,
    `--pids-limit=${c.resources.pids}`,
    '--mount',
    `type=volume,src=${volumeOf(c)},dst=/home/dev`,
  ];
  workspaceTargets(c.folders).forEach((dst, i) =>
    args.push('--mount', `type=bind,src=${c.folders[i]},dst=${dst}`),
  );
  let socketMount: string | undefined;
  if (c.dockerAccess) {
    if (!dockerSocket) throw new Error('Docker access needs the host Docker socket path.');
    socketMount = `type=bind,src=${dockerSocket.path},dst=/var/run/docker.sock`;
    args.push('--mount', socketMount);
    if (dockerSocket.gid !== undefined) args.push('--group-add', String(dockerSocket.gid));
  }
  if (c.network === 'none') args.push('--network=none');
  else if (c.network === 'host')
    args.push('--network=host'); // opt-in; no -p needed, the sandbox shares the host's ports
  else for (const p of ports) args.push('-p', `127.0.0.1:${p.host}:${p.container}`);
  const env: Record<string, string> = { ...c.env, AI_SANDBOX: '1', AI_SANDBOX_NAME: c.name };
  for (const k of Object.keys(env).sort()) args.push('-e', `${k}=${env[k]}`);
  args.push('-w', workspaceTargets(c.folders)[0] ?? '/workspaces', image);
  assertSafe(args, { allowHostNetwork: c.network === 'host', dockerSocketMount: socketMount });
  return args;
}

/** Last line of defence: refuse args that would weaken isolation. */
export function assertSafe(
  args: string[],
  opts: { allowHostNetwork?: boolean; dockerSocketMount?: string } = {},
): void {
  // Only the one exact socket mount the config asked for is exempt; any other docker.sock mention is refused.
  const joined = args.filter((a) => a !== opts.dockerSocketMount).join(' ');
  const bad = [
    /--privileged/,
    /docker\.sock/,
    /--cap-add/,
    /--pid[= ]host/,
    /--ipc[= ]host/,
    /--userns[= ]host/,
    ...(opts.allowHostNetwork ? [] : [/--network[= ]host/]),
    /seccomp[=:]unconfined/,
    /apparmor[=:]unconfined/,
    /--device/,
    /--volumes-from/,
  ];
  for (const re of bad)
    if (re.test(joined)) throw new Error(`Refusing unsafe docker argument (${re.source}).`);
  if (!args.includes('--cap-drop=ALL') || !args.includes('--security-opt=no-new-privileges'))
    throw new Error('Security defaults missing from docker create arguments.');
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-p' && !args[i + 1]?.startsWith('127.0.0.1:'))
      throw new Error('Ports must bind to 127.0.0.1.');
    if (args[i] === '-v' || args[i] === '--volume') throw new Error('Use --mount, not -v.');
  }
}

/** Render args as a copy-pasteable shell command (POSIX quoting). */
export function shellQuote(args: string[]): string {
  return args
    .map((a) => (/^[A-Za-z0-9_./:=,@%+-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`))
    .join(' ');
}

export function dockerCommandPreview(input: RunArgsInput, dockerPath = 'docker'): string {
  const args = createArgs(input);
  // The config label is a long base64 blob; shorten it in previews.
  const shown = args.map((a) =>
    a.startsWith('ai-sandbox.config=') ? 'ai-sandbox.config=<base64 config>' : a,
  );
  return `${dockerPath} ${shellQuote(shown)}`;
}
