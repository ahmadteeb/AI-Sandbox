import { describe, expect, it } from 'vitest';
import {
  CommandFailed,
  DaemonDown,
  DockerCli,
  DockerNotFound,
  Cancelled,
  stripAnsi,
} from '../../src/docker/cli';
import { detectDocker } from '../../src/docker/detect';
import { fakeSpawn, token } from './fakeSpawn';

describe('DockerCli', () => {
  it('collects stdout', async () => {
    const { fn, calls } = fakeSpawn(() => ({ stdout: 'hello\n' }));
    const r = await new DockerCli(undefined, fn).run(['ps']);
    expect(r).toEqual({ stdout: 'hello\n', stderr: '', code: 0 });
    expect(calls).toEqual([['ps']]);
  });

  it('maps ENOENT to DockerNotFound', async () => {
    const err = Object.assign(new Error('spawn docker ENOENT'), { code: 'ENOENT' });
    const { fn } = fakeSpawn(() => ({ error: err }));
    await expect(new DockerCli(undefined, fn).run(['ps'])).rejects.toBeInstanceOf(DockerNotFound);
  });

  it('maps daemon errors', async () => {
    const { fn } = fakeSpawn(() => ({
      stderr:
        'Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?',
      code: 1,
    }));
    await expect(new DockerCli(undefined, fn).run(['ps'])).rejects.toBeInstanceOf(DaemonDown);
  });

  it('maps other failures to CommandFailed and honours allowFailure', async () => {
    const { fn } = fakeSpawn(() => ({ stderr: 'Error: No such container: x', code: 1 }));
    const cli = new DockerCli(undefined, fn);
    await expect(cli.run(['rm', 'x'])).rejects.toBeInstanceOf(CommandFailed);
    expect((await cli.run(['rm', 'x'], { allowFailure: true })).code).toBe(1);
  });

  it('parses json lines', async () => {
    const { fn, calls } = fakeSpawn(() => ({ stdout: '{"a":1}\n{"a":2}\n' }));
    expect(await new DockerCli(undefined, fn).json(['ps', '-a'])).toEqual([{ a: 1 }, { a: 2 }]);
    expect(calls[0]).toEqual(['ps', '-a', '--format', '{{json .}}']);
  });

  it('streams lines including a trailing partial line', async () => {
    const { fn } = fakeSpawn(() => ({ stdout: 'one\ntwo\r\nthree', stderr: 'warn\n' }));
    const lines: string[] = [];
    await new DockerCli(undefined, fn).stream(['build'], (l, s) => lines.push(`${s}:${l}`));
    expect(lines.sort()).toEqual(['stderr:warn', 'stdout:one', 'stdout:three', 'stdout:two']);
  });

  it('cancels a running stream', async () => {
    const { fn } = fakeSpawn(() => ({ hang: true }));
    const t = token();
    const p = new DockerCli(undefined, fn).stream(['build'], () => {}, t);
    setTimeout(() => t.cancel(), 5);
    await expect(p).rejects.toBeInstanceOf(Cancelled);
  });

  it('strips ansi', () => expect(stripAnsi('\x1b[31mred\x1b[0m')).toBe('red'));
});

describe('detectDocker', () => {
  it('reports not-installed', async () => {
    const { fn } = fakeSpawn(() => ({ error: Object.assign(new Error('x'), { code: 'ENOENT' }) }));
    expect((await detectDocker(new DockerCli(undefined, fn))).state).toBe('not-installed');
  });

  it('reports daemon-down', async () => {
    const { fn } = fakeSpawn(() => ({
      stdout: '{"Client":{"Version":"27.0.1"},"Server":null}\n',
      stderr: 'Cannot connect to the Docker daemon',
      code: 1,
    }));
    expect(await detectDocker(new DockerCli(undefined, fn))).toMatchObject({
      state: 'daemon-down',
      clientVersion: '27.0.1',
    });
  });

  it('reports permission-denied with linux hint', async () => {
    const { fn } = fakeSpawn(() => ({
      stdout: '{"Client":{"Version":"27.0.1"},"Server":null}\n',
      stderr: 'permission denied while trying to connect to the Docker daemon socket',
      code: 1,
    }));
    const s = await detectDocker(new DockerCli(undefined, fn), 'linux');
    expect(s.state).toBe('permission-denied');
    expect(s.state === 'permission-denied' && s.hint).toContain('usermod -aG docker');
  });

  it('reports ready with host resources', async () => {
    const { fn } = fakeSpawn((args) =>
      args[0] === 'version'
        ? {
            stdout:
              '{"Client":{"Version":"27.0.1"},"Server":{"Version":"27.0.1","Os":"linux","Arch":"amd64"}}\n',
          }
        : { stdout: '{"NCPU":8,"MemTotal":17179869184,"OperatingSystem":"Docker Desktop"}\n' },
    );
    expect(await detectDocker(new DockerCli(undefined, fn))).toMatchObject({
      state: 'ready',
      serverVersion: '27.0.1',
      cpus: 8,
      memoryBytes: 17179869184,
      desktop: true,
    });
  });
});
