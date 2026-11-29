import { mkdtempSync } from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { hostDockerSocket } from '../../src/sandbox/dockerSocket';

describe('hostDockerSocket', () => {
  it('finds a unix socket and reports its group (linux)', async () => {
    const p = path.join(mkdtempSync(path.join(os.tmpdir(), 'ai-sandbox-sock-')), 'd.sock');
    const srv = net.createServer().listen(p);
    await new Promise((r) => srv.once('listening', r));
    try {
      const r = hostDockerSocket('linux', { DOCKER_HOST: `unix://${p}` });
      expect(r.path).toBe(p);
      expect(typeof r.gid).toBe('number');
      expect(hostDockerSocket('darwin', { DOCKER_HOST: `unix://${p}` }).gid).toBeUndefined();
    } finally {
      srv.close();
    }
  });
  it('explains when there is no socket', () => {
    expect(() => hostDockerSocket('linux', { DOCKER_HOST: 'unix:///nonexistent/x.sock' })).toThrow(
      /not found/,
    );
  });
  it('windows uses the Docker Desktop path', () =>
    expect(hostDockerSocket('win32', {}).path).toBe('//var/run/docker.sock'));
});
