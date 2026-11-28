import type { SandboxConfig } from './types';

export const LABEL = {
  marker: 'ai-sandbox',
  id: 'ai-sandbox.id',
  name: 'ai-sandbox.name',
  config: 'ai-sandbox.config',
} as const;

export function encodeConfig(config: SandboxConfig): string {
  return Buffer.from(JSON.stringify(config), 'utf8').toString('base64');
}

export function decodeConfig(value: string): SandboxConfig | undefined {
  try {
    return migrate(JSON.parse(Buffer.from(value, 'base64').toString('utf8')));
  } catch {
    return undefined;
  }
}

/** Upgrade older stored configs to the current schema. Only v1 exists today. */
export function migrate(raw: unknown): SandboxConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const c = raw as Partial<SandboxConfig> & { schemaVersion?: number };
  if (c.schemaVersion !== 1) return undefined; // unknown future version: ignore rather than guess
  if (typeof c.id !== 'string' || typeof c.name !== 'string' || !Array.isArray(c.folders)) return undefined;
  return c as SandboxConfig;
}

export function labelsFor(config: SandboxConfig): Record<string, string> {
  return {
    [LABEL.marker]: '1',
    [LABEL.id]: config.id,
    [LABEL.name]: config.name,
    [LABEL.config]: encodeConfig(config),
  };
}

export function labelArgs(labels: Record<string, string>): string[] {
  return Object.entries(labels).flatMap(([k, v]) => ['--label', `${k}=${v}`]);
}
