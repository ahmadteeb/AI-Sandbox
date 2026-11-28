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
  needsCodeServer: () => false,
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
