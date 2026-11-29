import type { SandboxConfig } from './types';

/** Human-readable list of what changed between two configs (edit flow → "Rebuild required"). */
export function configChanges(a: SandboxConfig, b: SandboxConfig): string[] {
  const out: string[] = [];
  const list = (x: unknown[]) => [...x].map(String).sort().join(', ') || '—';
  const cmp = (label: string, x: unknown, y: unknown) => {
    const sx = Array.isArray(x) ? list(x) : JSON.stringify(x);
    const sy = Array.isArray(y) ? list(y) : JSON.stringify(y);
    if (sx !== sy) out.push(`${label}: ${sx} → ${sy}`);
  };
  cmp('Mode', a.mode, b.mode);
  cmp('Folders', a.folders, b.folders);
  cmp('Ubuntu', a.ubuntu, b.ubuntu);
  cmp('Toolchains', a.toolchains, b.toolchains);
  cmp(
    'AI tools',
    a.aiTools.map((t) => t.id),
    b.aiTools.map((t) => t.id),
  );
  cmp('Extra apt packages', a.extraAptPackages, b.extraAptPackages);
  cmp('Network', a.network, b.network);
  cmp('Docker access', !!a.dockerAccess, !!b.dockerAccess);
  cmp('CPUs', a.resources.cpus, b.resources.cpus);
  cmp('Memory (GB)', a.resources.memoryGb, b.resources.memoryGb);
  cmp('PIDs limit', a.resources.pids, b.resources.pids);
  cmp('Ports', a.ports, b.ports);
  cmp('Environment', a.env, b.env);
  return out;
}
