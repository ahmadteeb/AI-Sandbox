import * as path from 'node:path';
import { labelArgs, labelsFor } from './labels';
import type { PortBinding, SandboxConfig } from './types';
import { containerName, homeVolume } from './types';

/** Host paths that must never be mounted (relative to the host home). */
export const FORBIDDEN_HOME_DIRS = ['.ssh', '.aws', '.gnupg', '.config', '.gitconfig', '.docker', '.kube'];

/** Map each host folder to a unique /workspaces/<name>. */
export function workspaceTargets(folders: string[]): string[] {
  const used = new Set<string>();
  return folders.map((f) => {
    const base = sanitizeSegment(basenameAny(f)) || 'workspace';
    let name = base;
    for (let i = 2; used.has(name); i++) name = `${base}-${i}`;
    used.add(name);
    return `/workspaces/${name}`;
  });
}

function basenameAny(p: string): string {
  return p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '';
}

function sanitizeSegment(s: string): string {
  return s.replace(/[^A-Za-z0-9._-]/g, '-').replace(/^\.+/, '');
}

function norm(p: string, win: boolean): string {
  const n = (win ? path.win32 : path.posix).resolve(p).replace(/[\\/]+$/, '');
  return win ? n.toLowerCase() : n;
}

/** Returns an error message when a host folder is not allowed to be mounted. */
export function validateFolder(folder: string, homeDir: string, platform: NodeJS.Platform = process.platform): string | undefined {
  const win = platform === 'win32';
  const p = path[win ? 'win32' : 'posix'];
  if (!p.isAbsolute(folder)) return 'Folder must be an absolute path.';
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
}

/** `docker create` arguments. All security defaults are hard-coded here and are not configurable. */
export function createArgs({ config, image, ports }: RunArgsInput): string[] {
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
    `type=volume,src=${homeVolume(c.name)},dst=/home/dev`,
  ];
  workspaceTargets(c.folders).forEach((dst, i) => args.push('--mount', `type=bind,src=${c.folders[i]},dst=${dst}`));
  if (c.network === 'none') args.push('--network=none');
  else for (const p of ports) args.push('-p', `127.0.0.1:${p.host}:${p.container}`);
  const env: Record<string, string> = { ...c.env, AI_SANDBOX: '1', AI_SANDBOX_NAME: c.name };
  for (const k of Object.keys(env).sort()) args.push('-e', `${k}=${env[k]}`);
  args.push('-w', workspaceTargets(c.folders)[0] ?? '/workspaces', image);
  assertSafe(args);
  return args;
}

/** Last line of defence: refuse args that would weaken isolation. */
export function assertSafe(args: string[]): void {
  const joined = args.join(' ');
  const bad = [
    /--privileged/,
    /docker\.sock/,
    /--cap-add/,
    /--pid[= ]host/,
    /--ipc[= ]host/,
    /--userns[= ]host/,
    /--network[= ]host/,
    /seccomp[=:]unconfined/,
    /apparmor[=:]unconfined/,
    /--device/,
    /--volumes-from/,
  ];
  for (const re of bad) if (re.test(joined)) throw new Error(`Refusing unsafe docker argument (${re.source}).`);
  if (!args.includes('--cap-drop=ALL') || !args.includes('--security-opt=no-new-privileges'))
    throw new Error('Security defaults missing from docker create arguments.');
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-p' && !args[i + 1]?.startsWith('127.0.0.1:')) throw new Error('Ports must bind to 127.0.0.1.');
    if ((args[i] === '-v' || args[i] === '--volume')) throw new Error('Use --mount, not -v.');
  }
}

/** Render args as a copy-pasteable shell command (POSIX quoting). */
export function shellQuote(args: string[]): string {
  return args.map((a) => (/^[A-Za-z0-9_./:=,@%+-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`)).join(' ');
}

export function dockerCommandPreview(input: RunArgsInput, dockerPath = 'docker'): string {
  const args = createArgs(input);
  // The config label is a long base64 blob; shorten it in previews.
  const shown = args.map((a) => (a.startsWith('ai-sandbox.config=') ? 'ai-sandbox.config=<base64 config>' : a));
  return `${dockerPath} ${shellQuote(shown)}`;
}
