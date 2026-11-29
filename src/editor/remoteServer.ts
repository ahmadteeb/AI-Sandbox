// Installs and runs the editor's remote server (REH) inside a sandbox and bridges a local TCP port to it.
// No `vscode` import: unit/docker-testable.
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, renameSync } from 'node:fs';
import * as net from 'node:net';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { SandboxManager } from '../sandbox/manager';
import type { Sandbox } from '../sandbox/types';

export const AUTHORITY = 'ai-sandbox';
export const authorityFor = (name: string) => `${AUTHORITY}+${name}`;

export function nameFromAuthority(authority: string): string | undefined {
  return /^ai-sandbox\+([a-z0-9][a-z0-9-]*)$/.exec(authority)?.[1];
}

/** The fields of the editor's product.json we need. */
export interface Product {
  version: string;
  commit: string;
  quality?: string;
  serverApplicationName?: string;
  serverDataFolderName?: string;
  serverDownloadUrlTemplate?: string;
  dataFolderName?: string;
  nameShort?: string;
}

export type Arch = 'x64' | 'arm64';

export function archOf(uname: string): Arch {
  const m = uname.trim();
  if (m === 'x86_64' || m === 'amd64') return 'x64';
  if (m === 'aarch64' || m === 'arm64') return 'arm64';
  throw new Error(`Unsupported sandbox CPU architecture "${m}".`);
}

export function downloadUrl(p: Product, arch: Arch): string {
  if (!p.serverDownloadUrlTemplate || !p.serverApplicationName)
    throw new Error(
      `${p.nameShort ?? 'This editor'} does not publish a remote server, so it cannot attach to a container.`,
    );
  return p.serverDownloadUrlTemplate
    .replaceAll('${os}', 'linux')
    .replaceAll('${arch}', arch)
    .replaceAll('${version}', p.version)
    .replaceAll('${commit}', p.commit)
    .replaceAll('${quality}', p.quality ?? 'stable');
}

const BASE = '/home/dev/.ai-sandbox';
export const SOCKET = '/tmp/ai-sandbox.sock';
export const serverDir = (p: Product) => `${BASE}/server/${p.commit}`;
const TOKEN_FILE = `${BASE}/server-token`;

type Log = (line: string) => void;

async function download(url: string, dest: string, log: Log, fetchFn: typeof fetch): Promise<void> {
  if (existsSync(dest)) return;
  mkdirSync(path.dirname(dest), { recursive: true });
  log(`Downloading ${url}`);
  const res = await fetchFn(url, { redirect: 'follow' });
  if (!res.ok || !res.body)
    throw new Error(`Could not download the editor server (HTTP ${res.status}) from ${url}`);
  const tmp = `${dest}.part`;
  await pipeline(Readable.fromWeb(res.body as never), createWriteStream(tmp));
  renameSync(tmp, dest);
}

/** Download (cached on the host) and unpack the server into the sandbox home volume. Returns its paths. */
export async function ensureServer(
  manager: SandboxManager,
  sb: Sandbox,
  p: Product,
  cacheDir: string,
  log: Log = () => {},
  fetchFn: typeof fetch = fetch,
): Promise<{ bin: string; node: string }> {
  const dir = serverDir(p);
  const bin = `${dir}/bin/${p.serverApplicationName}`;
  const node = `${dir}/node`;
  const id = sb.config.id;
  if ((await manager.exec(id, ['test', '-x', bin], { allowFailure: true })).code === 0) return { bin, node };
  const arch = archOf((await manager.exec(id, ['uname', '-m'])).stdout);
  const url = downloadUrl(p, arch);
  const file = path.join(cacheDir, `${p.commit}-${arch}.tar.gz`);
  await download(url, file, log, fetchFn);
  log('Installing the editor server in the sandbox…');
  await manager.exec(id, ['mkdir', '-p', `${BASE}/server`]);
  // Copy into a dev-owned directory: docker cp creates root-owned files, which dev can still delete there.
  await manager.copyTo(id, file, `${BASE}/server/server.tar.gz`);
  await manager.exec(id, [
    'sh',
    '-c',
    // Some editors wrap the archive in one top-level folder (e.g. vscode-server-linux-x64/); VSCodium's starts with "./".
    `rm -rf '${dir}' && mkdir -p '${dir}' && first=$(tar -tzf '${BASE}/server/server.tar.gz' | head -n1) && case "$first" in ./|.) s=0;; *) s=1;; esac && tar -xzf '${BASE}/server/server.tar.gz' -C '${dir}' --strip-components=$s && rm -f '${BASE}/server/server.tar.gz'`,
  ]);
  if ((await manager.exec(id, ['test', '-x', bin], { allowFailure: true })).code !== 0)
    throw new Error(`Editor server was unpacked but ${bin} is missing.`);
  return { bin, node };
}

/** Install the selected extensions (skips ones already present). Failures are returned, not thrown. */
export async function installExtensions(
  manager: SandboxManager,
  sb: Sandbox,
  bin: string,
  ids: string[],
  log: Log,
): Promise<string[]> {
  if (!ids.length) return [];
  const have = (await manager.exec(sb.config.id, [bin, '--list-extensions'], { allowFailure: true })).stdout
    .toLowerCase()
    .split('\n');
  const failed: string[] = [];
  for (const id of ids.filter((i) => !have.includes(i.toLowerCase()))) {
    log(`Installing extension ${id}…`);
    const r = await manager.exec(sb.config.id, [bin, '--install-extension', id, '--force'], {
      allowFailure: true,
    });
    log((r.stdout + r.stderr).trim());
    if (r.code !== 0) failed.push(id);
  }
  return failed;
}

/** Start the server on a unix socket (if not already running) and return its connection token. */
export async function startServer(
  manager: SandboxManager,
  sb: Sandbox,
  bin: string,
): Promise<{ token: string }> {
  const id = sb.config.id;
  const { stdout } = await manager.exec(id, [
    'sh',
    '-c',
    `umask 077; mkdir -p '${BASE}'; [ -s '${TOKEN_FILE}' ] || head -c 24 /dev/urandom | base64 | tr -d '=+/\\n' > '${TOKEN_FILE}'; cat '${TOKEN_FILE}'`,
  ]);
  const token = stdout.trim();
  // `[-]-socket-path` keeps pgrep from matching its own command line.
  const running =
    (await manager.exec(id, ['pgrep', '-f', `[-]-socket-path=${SOCKET}`], { allowFailure: true })).code === 0;
  if (!running) {
    await manager.exec(
      id,
      [
        'sh',
        '-c',
        `rm -f '${SOCKET}'; exec '${bin}' --start-server --socket-path='${SOCKET}' --connection-token-file='${TOKEN_FILE}' --accept-server-license-terms --telemetry-level=off > /tmp/ai-sandbox-server.log 2>&1`,
      ],
      { detach: true },
    );
  }
  for (let i = 0; i < 60; i++) {
    if ((await manager.exec(id, ['test', '-S', SOCKET], { allowFailure: true })).code === 0) return { token };
    await new Promise((r) => setTimeout(r, 500));
  }
  const log = (
    await manager.exec(id, ['tail', '-n', '20', '/tmp/ai-sandbox-server.log'], { allowFailure: true })
  ).stdout;
  throw new Error(`The editor server did not start in the sandbox.\n${log}`);
}

const BRIDGE =
  "const s=require('net').connect(process.argv[1]);process.stdin.pipe(s);s.pipe(process.stdout);s.on('error',()=>process.exit(1));s.on('close',()=>process.exit(0))";

/** Local 127.0.0.1 TCP port; each connection is piped through `docker exec -i` to the server's unix socket. */
export function startProxy(
  dockerPath: string,
  container: string,
  node: string,
): Promise<{ port: number; dispose(): void }> {
  const server = net.createServer((c) => {
    const p = spawn(dockerPath, ['exec', '-i', '-u', 'dev', container, node, '-e', BRIDGE, SOCKET], {
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const end = () => {
      c.destroy();
      p.kill();
    };
    c.pipe(p.stdin);
    p.stdout.pipe(c);
    p.stdin.on('error', () => undefined);
    c.on('close', end);
    c.on('error', end);
    p.on('close', () => c.destroy());
    p.on('error', end);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () =>
      resolve({ port: (server.address() as net.AddressInfo).port, dispose: () => server.close() }),
    );
  });
}

/** Insert `id` into argv.json's `enable-proposed-api` (JSON with comments), preserving the rest of the file. */
export function addProposedApi(text: string, id: string): string {
  const arr = /"enable-proposed-api"\s*:\s*\[/.exec(text);
  if (arr) {
    if (text.includes(`"${id}"`)) return text;
    const at = arr.index + arr[0].length;
    const empty = /^\s*\]/.test(text.slice(at)); // no trailing comma before "]"
    return `${text.slice(0, at)}\n        "${id}"${empty ? '' : ','}${text.slice(at)}`;
  }
  const end = text.lastIndexOf('}');
  if (end < 0) return `{\n    "enable-proposed-api": ["${id}"]\n}\n`;
  const lines = text.slice(0, end).split('\n');
  while (lines.length && (!lines.at(-1)!.trim() || lines.at(-1)!.trim().startsWith('//'))) lines.pop();
  const last = lines.at(-1)?.trimEnd() ?? '{';
  if (!last.endsWith('{') && !last.endsWith(',')) lines[lines.length - 1] = `${last},`;
  const rest = text.slice(0, end).split('\n').slice(lines.length).join('\n');
  return `${lines.join('\n')}\n    "enable-proposed-api": ["${id}"]${rest ? '\n' + rest : '\n'}${text.slice(end)}`;
}
