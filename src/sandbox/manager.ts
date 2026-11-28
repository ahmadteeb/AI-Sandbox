import { randomUUID } from 'node:crypto';
import * as net from 'node:net';
import type { CancelToken, DockerCli } from '../docker/cli';
import { Cancelled, stripAnsi } from '../docker/cli';
import type { HostInfo } from '../docker/detect';
import { generateDockerfile, imageTag, type ImageOptions } from './dockerfile';
import { decodeConfig, LABEL, labelArgs, labelsFor } from './labels';
import { createArgs, dockerCommandPreview, validateFolder } from './runArgs';
import type { CliInstall, PortBinding, Sandbox, SandboxConfig, SandboxState } from './types';
import { containerName, DEFAULT_RESOURCES, homeVolume } from './types';

export type BuildStep = 'pull' | 'build' | 'volume' | 'container' | 'start';
export const BUILD_STEPS: BuildStep[] = ['pull', 'build', 'volume', 'container', 'start'];

export interface BuildProgress {
  onStep?(step: BuildStep, status: 'running' | 'done' | 'error' | 'skipped', detail?: string): void;
  onLog?(line: string): void;
}

export interface ManagerDeps {
  cli: DockerCli;
  host: HostInfo;
  homeDir: string;
  /** Resolve CLI tool keys to install commands (from the catalog). */
  resolveClis(keys: string[]): CliInstall[];
  /** Whether the image needs code-server (editor fallback mode). */
  needsCodeServer(): boolean;
}

export const CODE_SERVER_PORT = 8080;
const NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])$/;

export function validateName(name: string, existing: string[] = []): string | undefined {
  if (name.length < 2 || name.length > 40) return 'Name must be 2–40 characters.';
  if (!NAME_RE.test(name)) return 'Use lowercase letters, digits and dashes (not at the start or end).';
  if (existing.includes(name)) return `A sandbox named "${name}" already exists.`;
  return undefined;
}

export function slugify(s: string): string {
  const slug = s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return slug.length >= 2 ? slug : `sandbox-${slug || 'x'}`.replace(/-$/, '');
}

/** Suggest a unique name based on the folder name. */
export function suggestName(folder: string, existing: string[]): string {
  const base = slugify(folder.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? 'sandbox').slice(0, 36).replace(/-+$/, '');
  let name = base;
  for (let i = 2; existing.includes(name); i++) name = `${base}-${i}`;
  return name;
}

export function newConfig(partial: Partial<SandboxConfig> = {}): SandboxConfig {
  return {
    id: randomUUID(),
    name: '',
    mode: 'per-project',
    folders: [],
    ubuntu: '24.04',
    toolchains: [],
    aiTools: [],
    extraAptPackages: [],
    network: 'full',
    resources: { ...DEFAULT_RESOURCES },
    ports: [],
    env: {},
    createdAt: new Date().toISOString(),
    schemaVersion: 1,
    ...partial,
  };
}

/** All validation errors for a config, keyed by field. */
export function validateConfig(c: SandboxConfig, existingNames: string[], homeDir: string, platform = process.platform) {
  const errors: Record<string, string> = {};
  const nameErr = validateName(c.name, existingNames);
  if (nameErr) errors.name = nameErr;
  if (!c.folders.length) errors.folders = 'Choose at least one folder.';
  if (c.mode === 'per-project' && c.folders.length > 1) errors.folders = 'Per-project sandboxes have exactly one folder.';
  for (const f of c.folders) {
    const e = validateFolder(f, homeDir, platform);
    if (e) errors.folders = `${f}: ${e}`;
  }
  if (!(c.resources.cpus > 0)) errors.cpus = 'CPUs must be > 0.';
  if (!(c.resources.memoryGb >= 1)) errors.memoryGb = 'Memory must be at least 1 GB.';
  if (!(c.resources.pids >= 64)) errors.pids = 'PIDs limit must be at least 64.';
  for (const p of c.ports) if (!Number.isInteger(p) || p < 1 || p > 65535) errors.ports = `Invalid port ${p}.`;
  for (const k of Object.keys(c.env)) if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) errors.env = `Invalid variable name "${k}".`;
  return errors;
}

interface InspectJson {
  Id: string;
  Name: string;
  Image: string;
  Config: { Labels: Record<string, string> | null; Image: string };
  State: { Status: string; Error?: string };
  NetworkSettings: { Ports: Record<string, { HostIp: string; HostPort: string }[] | null> | null };
}

function mapState(status: string): SandboxState {
  switch (status) {
    case 'running':
      return 'running';
    case 'restarting':
      return 'starting';
    case 'dead':
      return 'error';
    default:
      return 'stopped';
  }
}

export function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(port));
    });
  });
}

type Listener = () => void;

export class SandboxManager {
  /** Sandboxes that exist only in memory: being built, or whose build failed. */
  private pending = new Map<string, Sandbox>();
  private listeners = new Set<Listener>();
  private cache: Sandbox[] = [];
  private eventsToken?: { cancel(): void };
  private debounce?: NodeJS.Timeout;

  constructor(private readonly deps: ManagerDeps) {}

  onDidChange(l: Listener): { dispose(): void } {
    this.listeners.add(l);
    return { dispose: () => this.listeners.delete(l) };
  }

  private fire(): void {
    for (const l of this.listeners) l();
  }

  get cached(): Sandbox[] {
    return this.cache;
  }

  imageOptions(c: SandboxConfig): ImageOptions {
    const uid = this.deps.host.uid && this.deps.host.uid > 0 ? this.deps.host.uid : 1000;
    const gid = this.deps.host.gid && this.deps.host.gid > 0 ? this.deps.host.gid : 1000;
    const clis = this.deps.resolveClis(c.aiTools.filter((t) => t.kind === 'cli').map((t) => t.id));
    return {
      ubuntu: c.ubuntu,
      toolchains: c.toolchains,
      clis: clis.map(({ key, install }) => ({ key, install })),
      aptPackages: [...c.extraAptPackages, ...clis.flatMap((x) => x.apt ?? [])],
      uid,
      gid,
      codeServer: this.deps.needsCodeServer(),
    };
  }

  dockerfile(c: SandboxConfig): string {
    return generateDockerfile(this.imageOptions(c));
  }

  image(c: SandboxConfig): string {
    return imageTag(this.imageOptions(c));
  }

  /** Preview of the `docker create` command (ports shown as same-number bindings). */
  createCommandPreview(c: SandboxConfig): string {
    return dockerCommandPreview(
      { config: c, image: this.image(c), ports: this.portsFor(c).map((p) => ({ container: p, host: p })) },
      this.deps.cli.path,
    );
  }

  private portsFor(c: SandboxConfig): number[] {
    const ports = [...c.ports];
    if (this.deps.needsCodeServer() && !ports.includes(CODE_SERVER_PORT)) ports.push(CODE_SERVER_PORT);
    return ports;
  }

  async list(): Promise<Sandbox[]> {
    const { stdout } = await this.deps.cli.run(['ps', '-a', '-q', '--no-trunc', '--filter', `label=${LABEL.marker}=1`]);
    const ids = stdout.split('\n').filter(Boolean);
    const found: Sandbox[] = [];
    if (ids.length) {
      const { stdout: js } = await this.deps.cli.run(['inspect', ...ids]);
      for (const i of JSON.parse(js) as InspectJson[]) {
        const config = decodeConfig(i.Config.Labels?.[LABEL.config] ?? '');
        if (!config) continue;
        found.push({
          config,
          state: mapState(i.State.Status),
          containerName: i.Name.replace(/^\//, ''),
          containerId: i.Id,
          image: i.Config.Image,
          ports: parsePorts(i.NetworkSettings.Ports),
          error: i.State.Error || undefined,
        });
      }
    }
    for (const p of this.pending.values()) if (!found.some((f) => f.config.id === p.config.id)) found.push(p);
    found.sort((a, b) => a.config.name.localeCompare(b.config.name));
    this.cache = found;
    return found;
  }

  async get(id: string): Promise<Sandbox | undefined> {
    return (await this.list()).find((s) => s.config.id === id || s.config.name === id);
  }

  /** Build the image, create the home volume and container, then start it. */
  async create(config: SandboxConfig, progress: BuildProgress = {}, token?: CancelToken): Promise<Sandbox> {
    const existing = (await this.list()).filter((s) => s.config.id !== config.id).map((s) => s.config.name);
    const errors = validateConfig(config, existing, this.deps.homeDir, this.deps.host.platform);
    if (Object.keys(errors).length) throw new Error(Object.values(errors).join(' '));
    const sb: Sandbox = { config, state: 'building', containerName: containerName(config.name), ports: [] };
    this.pending.set(config.id, sb);
    this.fire();
    try {
      await this.buildImage(config, progress, token);
      await this.step('volume', progress, () => this.ensureVolume(config));
      await this.step('container', progress, () => this.createContainer(config));
      await this.step('start', progress, () => this.deps.cli.run(['start', containerName(config.name)], { token }));
      this.pending.delete(config.id);
      this.fire();
      return (await this.get(config.id)) ?? { ...sb, state: 'running' };
    } catch (e) {
      if (e instanceof Cancelled) this.pending.delete(config.id);
      else this.pending.set(config.id, { ...sb, state: 'error', error: (e as Error).message });
      this.fire();
      throw e;
    }
  }

  /** Forget a failed in-memory sandbox. */
  discardPending(id: string): void {
    if (this.pending.delete(id)) this.fire();
  }

  private async step<T>(step: BuildStep, p: BuildProgress, fn: () => Promise<T>): Promise<T> {
    p.onStep?.(step, 'running');
    try {
      const r = await fn();
      p.onStep?.(step, 'done');
      return r;
    } catch (e) {
      p.onStep?.(step, 'error', (e as Error).message);
      throw e;
    }
  }

  async buildImage(config: SandboxConfig, progress: BuildProgress = {}, token?: CancelToken): Promise<string> {
    const tag = this.image(config);
    const log = (l: string) => progress.onLog?.(stripAnsi(l));
    await this.step('pull', progress, () =>
      this.deps.cli.stream(['pull', `ubuntu:${config.ubuntu}`], log, token).catch(async (e) => {
        // Offline but already cached locally is fine.
        if (e instanceof Cancelled) throw e;
        const r = await this.deps.cli.run(['image', 'inspect', `ubuntu:${config.ubuntu}`], { allowFailure: true });
        if (r.code !== 0) throw e;
        log('Pull failed; using the locally cached base image.');
        return 0;
      }),
    );
    const o = this.imageOptions(config);
    const buildkit = await this.hasBuildx();
    await this.step('build', progress, () =>
      this.deps.cli.stream(
        [
          'build',
          ...(buildkit ? ['--progress=plain'] : []),
          '-t',
          tag,
          '--label',
          `${LABEL.marker}=1`,
          '--build-arg',
          `USER_UID=${o.uid}`,
          '--build-arg',
          `USER_GID=${o.gid}`,
          '-', // Dockerfile from stdin, no build context: nothing from the host is sent to the daemon
        ],
        log,
        token,
        { input: generateDockerfile(o), env: { DOCKER_BUILDKIT: buildkit ? '1' : '0' } },
      ),
    );
    return tag;
  }

  private buildx?: Promise<boolean>;
  /** BuildKit needs the buildx plugin; without it fall back to the legacy builder. */
  private hasBuildx(): Promise<boolean> {
    return (this.buildx ??= this.deps.cli
      .run(['buildx', 'version'], { allowFailure: true })
      .then((r) => r.code === 0, () => false));
  }

  private async ensureVolume(c: SandboxConfig): Promise<void> {
    const r = await this.deps.cli.run(['volume', 'inspect', homeVolume(c.name)], { allowFailure: true });
    if (r.code === 0) return;
    const l = labelsFor(c);
    delete l[LABEL.config];
    await this.deps.cli.run(['volume', 'create', ...labelArgs(l), homeVolume(c.name)]);
  }

  private async resolvePorts(c: SandboxConfig): Promise<PortBinding[]> {
    const out: PortBinding[] = [];
    for (const port of this.portsFor(c)) {
      const host = (await isPortFree(port)) ? port : await freePort();
      out.push({ container: port, host });
    }
    return out;
  }

  private async createContainer(c: SandboxConfig): Promise<void> {
    const ports = c.network === 'none' ? [] : await this.resolvePorts(c);
    await this.deps.cli.run(createArgs({ config: c, image: this.image(c), ports }));
  }

  async start(id: string): Promise<void> {
    await this.deps.cli.run(['start', await this.nameOf(id)]);
    this.fire();
  }

  async stop(id: string): Promise<void> {
    await this.deps.cli.run(['stop', '-t', '5', await this.nameOf(id)]);
    this.fire();
  }

  async restart(id: string): Promise<void> {
    await this.deps.cli.run(['restart', '-t', '5', await this.nameOf(id)]);
    this.fire();
  }

  /** Rebuild image and container from (optionally updated) config; the home volume is kept. */
  async rebuild(id: string, newConfig?: SandboxConfig, progress: BuildProgress = {}, token?: CancelToken): Promise<Sandbox> {
    const current = await this.get(id);
    if (!current) throw new Error(`Sandbox "${id}" not found.`);
    const config = { ...(newConfig ?? current.config), id: current.config.id, name: current.config.name };
    await this.buildImage(config, progress, token);
    await this.step('volume', progress, () => this.ensureVolume(config));
    await this.step('container', progress, async () => {
      await this.deps.cli.run(['rm', '-f', current.containerName], { allowFailure: true });
      await this.createContainer(config);
    });
    await this.step('start', progress, () => this.deps.cli.run(['start', containerName(config.name)]));
    this.fire();
    return (await this.get(config.id))!;
  }

  async remove(id: string, opts: { volume?: boolean } = {}): Promise<void> {
    const sb = await this.get(id);
    if (!sb) return;
    this.pending.delete(sb.config.id);
    await this.deps.cli.run(['rm', '-f', sb.containerName], { allowFailure: true });
    if (opts.volume) await this.deps.cli.run(['volume', 'rm', homeVolume(sb.config.name)], { allowFailure: true });
    this.fire();
  }

  async logs(id: string, onLine: (l: string) => void, opts: { follow?: boolean; tail?: number } = {}, token?: CancelToken) {
    const args = ['logs', '--tail', String(opts.tail ?? 500), ...(opts.follow ? ['-f'] : []), await this.nameOf(id)];
    return this.deps.cli.stream(args, (l) => onLine(stripAnsi(l)), token).catch((e) => {
      if (!(e instanceof Cancelled)) throw e;
      return 0;
    });
  }

  async stats(id: string): Promise<{ cpuPercent: number; memUsage: string; memPercent: number; pids: number } | undefined> {
    const [s] = await this.deps.cli.json<{ CPUPerc: string; MemUsage: string; MemPerc: string; PIDs: string }>([
      'stats',
      '--no-stream',
      await this.nameOf(id),
    ]);
    if (!s) return undefined;
    return {
      cpuPercent: parseFloat(s.CPUPerc) || 0,
      memUsage: s.MemUsage,
      memPercent: parseFloat(s.MemPerc) || 0,
      pids: parseInt(s.PIDs, 10) || 0,
    };
  }

  /** Run a command inside the sandbox as dev. */
  exec(id: string, cmd: string[], opts: { user?: string; token?: CancelToken } = {}) {
    return this.nameOf(id).then((n) => this.deps.cli.run(['exec', '-u', opts.user ?? 'dev', n, ...cmd], { token: opts.token }));
  }

  /** Stream `docker events` for sandbox containers; fires onDidChange (debounced). */
  watchEvents(): void {
    if (this.eventsToken) return;
    const listeners: (() => void)[] = [];
    const tok = {
      isCancellationRequested: false,
      onCancellationRequested: (l: () => void) => (listeners.push(l), { dispose() {} }),
      cancel() {
        this.isCancellationRequested = true;
        listeners.forEach((l) => l());
      },
    };
    this.eventsToken = tok;
    const loop = () =>
      this.deps.cli
        .stream(
          ['events', '--filter', `label=${LABEL.marker}=1`, '--filter', 'type=container', '--format', '{{json .}}'],
          () => {
            clearTimeout(this.debounce);
            this.debounce = setTimeout(() => this.fire(), 300);
          },
          tok,
        )
        .catch(() => undefined)
        .finally(() => {
          // Daemon restarted or went away: retry in a while unless disposed.
          if (!tok.isCancellationRequested) setTimeout(loop, 5000);
        });
    loop();
  }

  dispose(): void {
    this.eventsToken?.cancel();
    this.eventsToken = undefined;
    clearTimeout(this.debounce);
    this.listeners.clear();
  }

  private async nameOf(id: string): Promise<string> {
    const sb = this.cache.find((s) => s.config.id === id || s.config.name === id) ?? (await this.get(id));
    if (!sb) throw new Error(`Sandbox "${id}" not found.`);
    return sb.containerName;
  }
}

export function parsePorts(p: InspectJson['NetworkSettings']['Ports']): PortBinding[] {
  const out: PortBinding[] = [];
  for (const [k, binds] of Object.entries(p ?? {}))
    for (const b of binds ?? []) if (b.HostIp === '127.0.0.1') out.push({ container: parseInt(k, 10), host: parseInt(b.HostPort, 10) });
  return out;
}
