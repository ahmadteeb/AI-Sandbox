import { statSync } from 'node:fs';

/** The host Docker socket to hand to a sandbox that has Docker access. Linux/macOS only; rootless/TCP hosts are not supported. */
export function hostDockerSocket(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): { path: string; gid?: number } {
  const fromEnv = env.DOCKER_HOST?.startsWith('unix://')
    ? env.DOCKER_HOST.slice('unix://'.length)
    : undefined;
  if (platform === 'win32') return { path: fromEnv ?? '//var/run/docker.sock' }; // Docker Desktop maps this path
  const path = fromEnv ?? '/var/run/docker.sock';
  try {
    const st = statSync(path);
    if (!st.isSocket()) throw new Error('not a socket');
    // The non-root "dev" user needs the socket's group to be allowed to use it (Linux).
    return { path, gid: platform === 'linux' ? st.gid : undefined };
  } catch {
    throw new Error(
      `Docker socket not found at ${path}. Rootless Docker and TCP hosts are not supported: set DOCKER_HOST=unix://<socket> or turn Docker access off.`,
    );
  }
}
