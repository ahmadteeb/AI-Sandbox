import { describe, expect, it } from 'vitest';
import { DockerCli } from '../../src/docker/cli';
import { encodeConfig } from '../../src/sandbox/labels';
import { newConfig, SandboxManager } from '../../src/sandbox/manager';
import { fakeSpawn } from './fakeSpawn';

const host = { platform: 'linux' as const, cpus: 4, memoryBytes: 8e9, uid: 1500, gid: 1500 };

function manager(responder: Parameters<typeof fakeSpawn>[0]) {
  const { fn, calls } = fakeSpawn(responder);
  const m = new SandboxManager({
    cli: new DockerCli(undefined, fn),
    host,
    homeDir: '/home/u',
    resolveClis: (keys) => keys.map((key) => ({ key, install: `install ${key}` })),
    needsCodeServer: () => false,
  });
  return { m, calls };
}

describe('SandboxManager', () => {
  const cfg = newConfig({ name: 'demo', folders: ['/home/u/demo'] });
  const inspect = [
    {
      Id: 'abc',
      Name: '/ai-sandbox-demo',
      Image: 'sha',
      Config: {
        Labels: { 'ai-sandbox': '1', 'ai-sandbox.config': encodeConfig(cfg) },
        Image: 'ai-sandbox/24.04-x',
      },
      State: { Status: 'running' },
      NetworkSettings: { Ports: { '3000/tcp': [{ HostIp: '127.0.0.1', HostPort: '3001' }] } },
    },
  ];

  it('lists sandboxes from labels', async () => {
    const { m } = manager((a) => (a[0] === 'ps' ? { stdout: 'abc\n' } : { stdout: JSON.stringify(inspect) }));
    const [s] = await m.list();
    expect(s).toMatchObject({
      state: 'running',
      containerName: 'ai-sandbox-demo',
      ports: [{ container: 3000, host: 3001 }],
    });
    expect(s.config).toEqual(cfg);
  });

  it('create runs pull → build → volume → container → start with uid mapping', async () => {
    const { m, calls } = manager((a) =>
      a[0] === 'volume' && a[1] === 'inspect'
        ? { code: 1, stderr: 'no such volume' }
        : { stdout: a[0] === 'inspect' ? '[]' : '' },
    );
    const steps: string[] = [];
    await m.create(
      { ...cfg, aiTools: [{ id: 'claude-code-cli', kind: 'cli' }] },
      { onStep: (s, st) => steps.push(`${s}:${st}`) },
    );
    expect(steps).toEqual([
      'pull:running',
      'pull:done',
      'build:running',
      'build:done',
      'volume:running',
      'volume:done',
      'container:running',
      'container:done',
      'start:running',
      'start:done',
    ]);
    const cmds = calls.map((c) => c[0] + (c[0] === 'volume' ? ' ' + c[1] : ''));
    expect(cmds).toEqual(expect.arrayContaining(['pull', 'build', 'volume create', 'create', 'start']));
    const build = calls.find((c) => c[0] === 'build')!;
    expect(build).toContain('USER_UID=1500');
    expect(build.at(-1)).toBe('-');
    expect(calls.find((c) => c[0] === 'create')).toContain('--cap-drop=ALL');
  });

  it('create rejects invalid configs before touching docker', async () => {
    const { m, calls } = manager(() => ({ stdout: '' }));
    await expect(m.create(newConfig({ name: 'x', folders: ['/home/u'] }))).rejects.toThrow();
    expect(calls.every((c) => c[0] === 'ps')).toBe(true);
  });

  it('a failed build leaves an error sandbox in the list', async () => {
    const { m } = manager((a) => (a[0] === 'build' ? { code: 1, stderr: 'boom' } : { stdout: '' }));
    await expect(m.create(cfg)).rejects.toThrow(/boom/);
    const [s] = await m.list();
    expect(s.state).toBe('error');
    m.discardPending(cfg.id);
    expect(await m.list()).toEqual([]);
  });

  it('remove deletes the volume only on request', async () => {
    const { m, calls } = manager((a) =>
      a[0] === 'ps' ? { stdout: 'abc\n' } : a[0] === 'inspect' ? { stdout: JSON.stringify(inspect) } : {},
    );
    await m.remove(cfg.id);
    expect(calls.some((c) => c[0] === 'volume')).toBe(false);
    await m.remove(cfg.id, { volume: true });
    expect(calls).toContainEqual(['volume', 'rm', 'ai-sandbox-demo-home']);
  });
});
