import { mkdtempSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { DockerCli } from '../../src/docker/cli';
import { detectDocker, hostInfo } from '../../src/docker/detect';
import { startCodeServer } from '../../src/editor/codeserver';
import { newConfig, SandboxManager } from '../../src/sandbox/manager';

const cli = new DockerCli();
const ready = (await detectDocker(cli)).state === 'ready';
const project = mkdtempSync(path.join(os.tmpdir(), 'ai-sandbox-cs-'));
const manager = new SandboxManager({
  cli,
  host: hostInfo(),
  homeDir: os.homedir(),
  resolveClis: () => [],
  needsCodeServer: () => true,
});
const store = new Map<string, string>();
const secrets = {
  get: async (k: string) => store.get(k),
  store: async (k: string, v: string) => void store.set(k, v),
} as never;

describe.skipIf(!ready)('code-server fallback (real docker)', () => {
  const config = newConfig({ name: `cs-${Date.now().toString(36)}`, folders: [project] });
  afterAll(async () => {
    await manager.remove(config.id, { volume: true }).catch(() => undefined);
    rmSync(project, { recursive: true, force: true });
  });

  it('serves code-server on 127.0.0.1 with password auth', async () => {
    await manager.create(config);
    const sb = (await manager.get(config.id))!;
    expect(sb.ports.find((p) => p.container === 8080)).toBeTruthy();
    const { url, password } = await startCodeServer(manager, secrets, sb);
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    expect(password.length).toBeGreaterThanOrEqual(20);
    const res = await fetch(url, { redirect: 'manual' });
    expect([302, 401, 200]).toContain(res.status);
    if (res.status === 302) expect(res.headers.get('location')).toMatch(/login/);
    // running as dev, not root
    const { stdout } = await manager.exec(config.id, ['sh', '-c', 'ps -o user= -C node | sort -u']);
    expect(stdout.trim()).toBe('dev');
  });
});
