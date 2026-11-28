import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import type { CancelToken } from '../docker/cli';
import { CODE_SERVER_PORT, type SandboxManager } from '../sandbox/manager';
import { workspaceTargets } from '../sandbox/runArgs';
import type { Sandbox } from '../sandbox/types';
import { extensionIds, workspaceFile } from './devcontainers';

export const secretKey = (name: string) => `aiSandbox.codeServer.password.${name}`;

export async function getPassword(secrets: vscode.SecretStorage, name: string): Promise<string> {
  let pw = await secrets.get(secretKey(name));
  if (!pw) {
    pw = randomBytes(18).toString('base64url');
    await secrets.store(secretKey(name), pw);
  }
  return pw;
}

export class CodeServerUnavailable extends Error {}

export function hostPort(sb: Sandbox): number | undefined {
  return sb.ports.find((p) => p.container === CODE_SERVER_PORT)?.host;
}

async function hasCodeServer(manager: SandboxManager, sb: Sandbox): Promise<boolean> {
  return (
    (await manager.exec(sb.config.id, ['sh', '-c', 'command -v code-server'], { allowFailure: true }))
      .code === 0
  );
}

/** Install selected extensions with code-server (from Open VSX). Returns ids that failed. */
export async function installCodeServerExtensions(
  manager: SandboxManager,
  sb: Sandbox,
  log: (l: string) => void,
  token?: CancelToken,
): Promise<string[]> {
  const failed: string[] = [];
  for (const id of extensionIds(sb)) {
    if (token?.isCancellationRequested) break;
    const r = await manager.exec(sb.config.id, ['code-server', '--install-extension', id], {
      allowFailure: true,
      token,
    });
    log((r.stdout + r.stderr).trim());
    if (r.code !== 0) failed.push(id);
  }
  return failed;
}

/** Start code-server inside the sandbox (127.0.0.1-published port, password auth) and return its URL. */
export async function startCodeServer(
  manager: SandboxManager,
  secrets: vscode.SecretStorage,
  sb: Sandbox,
): Promise<{ url: string; password: string }> {
  if (sb.config.network === 'none')
    throw new CodeServerUnavailable(
      'code-server needs a published port, which is unavailable when the sandbox network is disabled. Use the sandbox terminal, or install a Dev Containers extension.',
    );
  if (!(await hasCodeServer(manager, sb)) || !hostPort(sb))
    throw new CodeServerUnavailable(
      `Sandbox "${sb.config.name}" was built without code-server. Rebuild it to enable code-server mode.`,
    );
  const port = hostPort(sb)!;
  const password = await getPassword(secrets, sb.config.name);
  const running =
    (await manager.exec(sb.config.id, ['pgrep', '-f', 'code-server'], { allowFailure: true })).code === 0;
  if (!running) {
    const shared = sb.config.mode === 'shared' || sb.config.folders.length > 1;
    const target = shared
      ? workspaceFile(sb).path
      : (workspaceTargets(sb.config.folders)[0] ?? '/workspaces');
    if (shared) {
      const wf = workspaceFile(sb);
      await manager.exec(
        sb.config.id,
        ['sh', '-c', `mkdir -p "$(dirname '${wf.path}')" && cat > '${wf.path}'`],
        { input: wf.content },
      );
    }
    // Bind inside the container; Docker publishes it on 127.0.0.1 only.
    await manager.exec(
      sb.config.id,
      [
        'sh',
        '-c',
        `code-server --bind-addr 0.0.0.0:${CODE_SERVER_PORT} --auth password --disable-telemetry --disable-update-check '${target}' > /tmp/code-server.log 2>&1`,
      ],
      { detach: true, env: { PASSWORD: password } },
    );
  }
  const url = `http://127.0.0.1:${port}/`;
  await waitForHttp(`${url}healthz`, 30_000);
  return { url, password };
}

async function waitForHttp(url: string, timeoutMs: number): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (r.status < 500) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('code-server did not start within 30 s (see /tmp/code-server.log in the sandbox).');
}

export async function openViaCodeServer(
  manager: SandboxManager,
  secrets: vscode.SecretStorage,
  sb: Sandbox,
  openIn: 'external' | 'simpleBrowser',
): Promise<void> {
  const { url, password } = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `Starting code-server in ${sb.config.name}…` },
    () => startCodeServer(manager, secrets, sb),
  );
  if (openIn === 'simpleBrowser') await vscode.commands.executeCommand('simpleBrowser.show', url);
  else await vscode.env.openExternal(vscode.Uri.parse(url));
  const pick = await vscode.window.showInformationMessage(
    `code-server for "${sb.config.name}" is running at ${url} (only reachable from this machine).`,
    'Copy password',
  );
  if (pick) await vscode.env.clipboard.writeText(password);
}
