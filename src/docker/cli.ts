import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from 'node:child_process';

export type SpawnFn = (cmd: string, args: string[], opts: SpawnOptions) => ChildProcess;

/** Minimal cancellation shape compatible with vscode.CancellationToken. */
export interface CancelToken {
  isCancellationRequested: boolean;
  onCancellationRequested(listener: () => void): { dispose(): void };
}

export interface RunOptions {
  input?: string;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  token?: CancelToken;
  /** Do not throw on non-zero exit. */
  allowFailure?: boolean;
}

export interface RunResult {
  stdout: string;
  stderr: string;
  code: number;
}

export class DockerError extends Error {
  constructor(
    message: string,
    readonly stderr = '',
    readonly code = -1,
  ) {
    super(message);
    this.name = new.target.name;
  }
}
export class DockerNotFound extends DockerError {}
export class DaemonDown extends DockerError {}
export class PermissionDenied extends DockerError {}
export class CommandFailed extends DockerError {}
export class Cancelled extends DockerError {}

/** Map docker CLI stderr to a typed error. */
export function mapError(args: string[], stderr: string, code: number): DockerError {
  const s = stderr.toLowerCase();
  if (s.includes('permission denied') && s.includes('docker'))
    return new PermissionDenied('Permission denied while connecting to the Docker daemon.', stderr, code);
  if (
    s.includes('cannot connect to the docker daemon') ||
    s.includes('is the docker daemon running') ||
    s.includes('error during connect') ||
    s.includes('docker desktop is not running') ||
    s.includes('the system cannot find the file specified')
  )
    return new DaemonDown('The Docker daemon is not running.', stderr, code);
  const lines = stderr
    .trim()
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const first =
    [...lines].reverse().find((l) => /error|denied|failed|not found|no such/i.test(l)) ??
    lines.pop() ??
    `exit code ${code}`;
  return new CommandFailed(`docker ${args[0] ?? ''} failed: ${first}`, stderr, code);
}

export class DockerCli {
  constructor(
    private readonly dockerPath: () => string = () => 'docker',
    private readonly spawnFn: SpawnFn = nodeSpawn,
  ) {}

  get path(): string {
    return this.dockerPath();
  }

  /** Run docker and collect output. Throws a typed DockerError on failure unless allowFailure. */
  run(args: string[], opts: RunOptions = {}): Promise<RunResult> {
    let stdout = '';
    let stderr = '';
    return this.exec(
      args,
      opts,
      (d) => (stdout += d),
      (d) => (stderr += d),
    ).then(
      (code) => {
        if (code !== 0 && !opts.allowFailure) throw mapError(args, stderr, code);
        return { stdout, stderr, code };
      },
      (e) => {
        throw e;
      },
    );
  }

  /** Run docker and call onLine for every stdout/stderr line. Resolves with the exit code; throws on failure. */
  async stream(
    args: string[],
    onLine: (line: string, source: 'stdout' | 'stderr') => void,
    token?: CancelToken,
    opts: Omit<RunOptions, 'token'> = {},
  ): Promise<number> {
    const buf = { stdout: '', stderr: '' };
    let tail = '';
    const feed = (source: 'stdout' | 'stderr') => (d: string) => {
      buf[source] += d;
      const lines = buf[source].split(/\r?\n|\r/);
      buf[source] = lines.pop() ?? '';
      for (const l of lines) {
        if (source === 'stderr') tail = (tail + l + '\n').slice(-4000);
        onLine(l, source);
      }
    };
    const code = await this.exec(args, { ...opts, token }, feed('stdout'), feed('stderr'));
    for (const source of ['stdout', 'stderr'] as const) if (buf[source]) onLine(buf[source], source);
    if (code !== 0 && !opts.allowFailure) throw mapError(args, tail + buf.stderr, code);
    return code;
  }

  /** `docker <args> --format '{{json .}}'` → one parsed object per line. */
  async json<T = Record<string, unknown>>(args: string[], opts?: RunOptions): Promise<T[]> {
    const { stdout } = await this.run([...args, '--format', '{{json .}}'], opts);
    return parseJsonLines<T>(stdout);
  }

  private exec(
    args: string[],
    opts: RunOptions,
    onOut: (d: string) => void,
    onErr: (d: string) => void,
  ): Promise<number> {
    return new Promise((resolve, reject) => {
      if (opts.token?.isCancellationRequested) return reject(new Cancelled('Cancelled'));
      let child: ChildProcess;
      try {
        child = this.spawnFn(this.path, args, {
          cwd: opts.cwd,
          env: { ...process.env, ...opts.env },
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        });
      } catch (e) {
        return reject(toSpawnError(e, this.path));
      }
      let cancelled = false;
      const sub = opts.token?.onCancellationRequested(() => {
        cancelled = true;
        child.kill();
      });
      child.stdout?.setEncoding('utf8').on('data', onOut);
      child.stderr?.setEncoding('utf8').on('data', onErr);
      child.on('error', (e) => {
        sub?.dispose();
        reject(toSpawnError(e, this.path));
      });
      child.on('close', (code) => {
        sub?.dispose();
        if (cancelled) reject(new Cancelled('Cancelled'));
        else resolve(code ?? -1);
      });
      if (opts.input !== undefined) child.stdin?.end(opts.input);
      else child.stdin?.end();
    });
  }
}

function toSpawnError(e: unknown, path: string): DockerError {
  const err = e as NodeJS.ErrnoException;
  if (err?.code === 'ENOENT') return new DockerNotFound(`Docker CLI not found ("${path}").`);
  if (err?.code === 'EACCES') return new PermissionDenied(`Cannot execute "${path}".`);
  return new CommandFailed(String(err?.message ?? e));
}

export function parseJsonLines<T>(text: string): T[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => JSON.parse(l) as T);
}

/** Remove ANSI escape sequences (build logs). */
export function stripAnsi(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g, '');
}
