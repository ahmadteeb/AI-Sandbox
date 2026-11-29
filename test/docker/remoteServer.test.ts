import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { DockerCli } from '../../src/docker/cli';
import { detectDocker, hostInfo } from '../../src/docker/detect';
import { ensureServer, startProxy, startServer, type Product } from '../../src/editor/remoteServer';
import { newConfig, SandboxManager } from '../../src/sandbox/manager';

const cli = new DockerCli();
const ready = (await detectDocker(cli)).state === 'ready';
const VERSION = '1.135.06055';
const product: Product = {
  version: VERSION,
  commit: '1a46a584725d5dd330e0bcd7f5510f24990efcf2',
  quality: 'stable',
  nameShort: 'VSCodium',
  serverApplicationName: 'codium-server',
  serverDownloadUrlTemplate: `https://github.com/VSCodium/vscodium/releases/download/${VERSION}/vscodium-reh-\${os}-\${arch}-${VERSION}.tar.gz`,
};
// Keep the ~125 MB download between runs.
const cache = path.join(os.tmpdir(), 'ai-sandbox-test-server-cache');
const project = mkdtempSync(path.join(os.tmpdir(), 'ai-sandbox-rs-'));
const manager = new SandboxManager({ cli, host: hostInfo(), homeDir: os.homedir(), resolveClis: () => [] });

describe.skipIf(!ready)('editor server in a sandbox (real docker)', () => {
  const config = newConfig({ name: `rs-${Date.now().toString(36)}`, folders: [project], network: 'none' });
  afterAll(async () => {
    await manager.remove(config.id, { volume: true }).catch(() => undefined);
    rmSync(project, { recursive: true, force: true });
  });

  it('installs, starts and answers through the proxy — even with network none', async () => {
    await manager.create(config);
    const sb = (await manager.get(config.id))!;
    const lines: string[] = [];
    const { bin, node } = await ensureServer(manager, sb, product, cache, (l) => lines.push(l));
    expect(
      existsSync(path.join(cache, `${product.commit}-${process.arch === 'arm64' ? 'arm64' : 'x64'}.tar.gz`)),
    ).toBe(true);
    const { token } = await startServer(manager, sb, bin);
    expect(token.length).toBeGreaterThanOrEqual(24);
    const again = await startServer(manager, sb, bin); // reuse, same token, no second server
    expect(again.token).toBe(token);
    const proxy = await startProxy(manager.dockerPath, sb.containerName, node);
    try {
      const res = await fetch(`http://127.0.0.1:${proxy.port}/version?tkn=${token}`);
      expect(res.status).toBe(200);
      expect((await res.text()).trim()).toBe(product.commit);
    } finally {
      proxy.dispose();
    }
    // runs as dev
    const { stdout } = await manager.exec(config.id, [
      'sh',
      '-c',
      "ps -o user= -p $(pgrep -f '[-]-socket-path' | head -n1)",
    ]);
    expect(stdout.trim()).toBe('dev');
  });

  it('unpacks an archive wrapped in a top-level folder (Microsoft-style layout)', async () => {
    const sb = (await manager.get(config.id))!;
    const w = mkdtempSync(path.join(os.tmpdir(), 'ai-sandbox-wrap-'));
    mkdirSync(path.join(w, 'vscode-server-linux-x64', 'bin'), { recursive: true });
    writeFileSync(path.join(w, 'vscode-server-linux-x64', 'bin', 'fake-server'), '#!/bin/sh\nexit 0\n');
    chmodSync(path.join(w, 'vscode-server-linux-x64', 'bin', 'fake-server'), 0o755);
    execFileSync('tar', ['-czf', path.join(w, 'a.tgz'), '-C', w, 'vscode-server-linux-x64']);
    const fake: Product = {
      version: '1',
      commit: 'wrapped',
      serverApplicationName: 'fake-server',
      serverDownloadUrlTemplate: 'http://x/${commit}',
    };
    const fetchFn = (async () =>
      new Response(readFileSync(path.join(w, 'a.tgz')))) as unknown as typeof fetch;
    const { bin } = await ensureServer(manager, sb, fake, path.join(w, 'cache'), () => {}, fetchFn);
    expect((await manager.exec(config.id, ['test', '-x', bin], { allowFailure: true })).code).toBe(0);
    rmSync(w, { recursive: true, force: true });
  });
});
