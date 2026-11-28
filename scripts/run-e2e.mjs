// Runs the extension-host smoke test; skips cleanly when no display / VS Code download is possible.
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';

const hasDisplay = process.platform !== 'linux' || process.env.DISPLAY || process.env.WAYLAND_DISPLAY;
const xvfb = spawnSync('sh', ['-c', 'command -v xvfb-run'], { encoding: 'utf8' }).stdout.trim();
if (!hasDisplay && !xvfb) {
  console.log('SKIP e2e: no display and xvfb-run not found');
  process.exit(0);
}
await build({
  entryPoints: ['test/e2e/smoke.test.ts'],
  outfile: 'out/e2e/smoke.test.js',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['vscode', 'mocha'],
});
const cmd = !hasDisplay && xvfb ? ['xvfb-run', '-a', 'npx', 'vscode-test'] : ['npx', 'vscode-test'];
const r = spawnSync(cmd[0], cmd.slice(1), { stdio: 'pipe', encoding: 'utf8' });
process.stdout.write(r.stdout ?? '');
process.stderr.write(r.stderr ?? '');
if (
  r.status !== 0 &&
  /ENOTFOUND|EAI_AGAIN|getaddrinfo|Failed to download/i.test((r.stdout ?? '') + (r.stderr ?? ''))
) {
  console.log('SKIP e2e: could not download VS Code (offline?)');
  process.exit(0);
}
process.exit(r.status ?? 1);
