import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { DockerCli } from '../../src/docker/cli';
import { detectDocker, hostInfo } from '../../src/docker/detect';
import { newConfig, SandboxManager } from '../../src/sandbox/manager';

const cli = new DockerCli();
const status = await detectDocker(cli);
const ready = status.state === 'ready';
if (!ready) console.log(`SKIP docker integration tests: ${status.state}`);

// Project folder must not be the home dir itself; a temp dir under the OS tmp is fine.
const project = mkdtempSync(path.join(os.tmpdir(), 'ai-sandbox-it-'));
writeFileSync(path.join(project, 'hello.txt'), 'hi');
const name = `it-${Date.now().toString(36)}`;

const manager = new SandboxManager({
  cli,
  host: hostInfo(),
  homeDir: os.homedir(),
  resolveClis: () => [],
});

describe.skipIf(!ready)('real docker sandbox', () => {
  const config = newConfig({ name, folders: [project] });

  afterAll(async () => {
    await manager.remove(config.id, { volume: true }).catch(() => undefined);
    rmSync(project, { recursive: true, force: true });
  });

  it('creates and starts a sandbox', async () => {
    const sb = await manager.create(config, { onLog: () => {} });
    expect(sb.state).toBe('running');
  });

  it('runs as the non-root dev user mapped to the host uid', async () => {
    const { stdout } = await manager.exec(config.id, ['id', '-u']);
    const expected = process.platform === 'linux' && process.getuid!() > 0 ? process.getuid!() : 1000;
    expect(Number(stdout.trim())).toBe(expected);
    expect((await manager.exec(config.id, ['whoami'])).stdout.trim()).toBe('dev');
  });

  it('has all capabilities dropped and no-new-privileges', async () => {
    const { stdout } = await manager.exec(config.id, ['grep', 'Cap\\|NoNewPrivs', '/proc/self/status']);
    for (const l of stdout.split('\n').filter((x) => x.startsWith('Cap'))) {
      if (/CapBnd|CapPrm|CapEff/.test(l)) expect(l).toMatch(/0000000000000000$/);
    }
    expect(stdout).toMatch(/NoNewPrivs:\s+1/);
  });

  it('cannot see the docker socket or host home', async () => {
    const r = await manager.exec(config.id, [
      'sh',
      '-c',
      'ls /var/run/docker.sock /run/docker.sock 2>&1; echo; ls /workspaces',
    ]);
    expect(r.stdout).toMatch(/No such file/);
    expect(r.stdout).toContain(path.basename(project));
  });

  it('sees the mounted project', async () => {
    const { stdout } = await manager.exec(config.id, [
      'cat',
      `/workspaces/${path.basename(project)}/hello.txt`,
    ]);
    expect(stdout).toBe('hi');
  });

  it('lists, stops and starts', async () => {
    expect((await manager.list()).find((s) => s.config.id === config.id)?.state).toBe('running');
    await manager.stop(config.id);
    expect((await manager.get(config.id))?.state).toBe('stopped');
    await manager.start(config.id);
    expect((await manager.get(config.id))?.state).toBe('running');
  });
});

describe.skipIf(!ready)('editing a live sandbox (real docker)', () => {
  const editProject = mkdtempSync(path.join(os.tmpdir(), 'ai-sandbox-ed-'));
  const edit = newConfig({ name: `ed-${Date.now().toString(36)}`, folders: [editProject] });
  const mode = async () =>
    (
      await cli.run(['inspect', `ai-sandbox-${edit.name}`, '--format', '{{.HostConfig.NetworkMode}}'])
    ).stdout.trim();

  afterAll(async () => {
    await manager.remove(edit.id, { volume: true }).catch(() => undefined);
    rmSync(editProject, { recursive: true, force: true });
  });

  it('defaults publish nothing — in particular not 8080', async () => {
    await manager.create(edit);
    const sb = (await manager.get(edit.id))!;
    expect(sb.ports).toEqual([]);
    expect(await mode()).toBe('bridge');
  });

  it('switches to the host network, keeping the home volume', async () => {
    await manager.exec(edit.id, ['sh', '-c', 'echo kept > ~/marker']);
    await manager.rebuild(edit.id, { ...edit, network: 'host' });
    expect(await mode()).toBe('host');
    expect((await manager.exec(edit.id, ['cat', '/home/dev/marker'])).stdout.trim()).toBe('kept');
    // still locked down
    const { stdout } = await manager.exec(edit.id, ['grep', 'CapEff\\|NoNewPrivs', '/proc/self/status']);
    expect(stdout).toMatch(/CapEff:\s+0{16}/);
    expect(stdout).toMatch(/NoNewPrivs:\s+1/);
  });

  it('adds a forwarded port on 127.0.0.1 only', async () => {
    await manager.rebuild(edit.id, { ...edit, network: 'full', ports: [3000] });
    const sb = (await manager.get(edit.id))!;
    expect(sb.ports).toHaveLength(1);
    expect(sb.ports[0].container).toBe(3000);
    const bind = (
      await cli.run(['inspect', `ai-sandbox-${edit.name}`, '--format', '{{json .HostConfig.PortBindings}}'])
    ).stdout;
    expect(bind).toContain('"HostIp":"127.0.0.1"');
  });

  it('renames the sandbox, env vars apply, and the home volume survives', async () => {
    const renamed = `${edit.name}-r`;
    const sb = await manager.rebuild(edit.id, { ...edit, name: renamed, env: { FOO: 'bar' } });
    expect(sb.containerName).toBe(`ai-sandbox-${renamed}`);
    expect((await manager.exec(edit.id, ['cat', '/home/dev/marker'])).stdout.trim()).toBe('kept');
    expect((await manager.exec(edit.id, ['sh', '-c', 'echo $FOO'])).stdout.trim()).toBe('bar');
    expect((await manager.list()).filter((x) => x.config.id === edit.id)).toHaveLength(1); // old container is gone
    await expect(manager.rebuild(edit.id, { ...edit, name: 'Bad Name' })).rejects.toThrow(/lowercase/);
    await manager.remove(edit.id, { volume: true });
    expect(
      (await cli.run(['volume', 'ls', '-q', '--filter', `name=ai-sandbox-${edit.name}-home`])).stdout.trim(),
    ).toBe('');
  });
});

describe.skipIf(!ready)('docker access (real docker, opt-in)', () => {
  const dockerProject = mkdtempSync(path.join(os.tmpdir(), 'ai-sandbox-da-'));
  const cfg = newConfig({ name: `da-${Date.now().toString(36)}`, folders: [dockerProject] });

  afterAll(async () => {
    await manager.remove(cfg.id, { volume: true }).catch(() => undefined);
    rmSync(dockerProject, { recursive: true, force: true });
  });

  it('is off by default: no socket in a normal sandbox', async () => {
    await manager.create(cfg);
    const r = await manager.exec(cfg.id, [
      'sh',
      '-c',
      'test -e /var/run/docker.sock && echo present || echo absent',
    ]);
    expect(r.stdout.trim()).toBe('absent');
  });

  it('when enabled, the non-root dev user can drive the host docker — and stays locked down otherwise', async () => {
    await manager.rebuild(cfg.id, { ...cfg, dockerAccess: true });
    const ps = await manager.exec(cfg.id, ['docker', 'ps', '--format', '{{.Names}}']);
    expect(ps.stdout).toContain(`ai-sandbox-${cfg.name}`); // it can see itself through the host daemon
    expect((await manager.exec(cfg.id, ['id', '-u'])).stdout.trim()).not.toBe('0');
    const { stdout } = await manager.exec(cfg.id, ['grep', 'CapEff\\|NoNewPrivs', '/proc/self/status']);
    expect(stdout).toMatch(/CapEff:\s+0{16}/);
    expect(stdout).toMatch(/NoNewPrivs:\s+1/);
    // and turning it off again removes the socket
    await manager.rebuild(cfg.id, { ...cfg, dockerAccess: false });
    const gone = await manager.exec(cfg.id, [
      'sh',
      '-c',
      'test -e /var/run/docker.sock && echo present || echo absent',
    ]);
    expect(gone.stdout.trim()).toBe('absent');
  });
});
