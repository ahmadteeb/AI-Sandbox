import { describe, expect, it } from 'vitest';
import { configChanges } from '../../src/sandbox/diff';
import { newConfig } from '../../src/sandbox/manager';
import { csp, nonce } from '../../src/ui/webviews/panel';

describe('webview CSP', () => {
  it('is strict: nonce scripts only, no unsafe-inline/eval', () => {
    const n = nonce();
    const p = csp('vscode-resource:', n);
    expect(p).toContain("default-src 'none'");
    expect(p).toContain(`script-src 'nonce-${n}'`);
    expect(p).not.toMatch(/unsafe-(inline|eval)/);
    expect(n).toMatch(/^[A-Za-z0-9]{16,}$/);
  });
});

describe('edit flow diff', () => {
  it('lists what changed', () => {
    const a = newConfig({ name: 'x', folders: ['/p'] });
    const b = {
      ...a,
      toolchains: ['node' as const],
      network: 'none' as const,
      resources: { ...a.resources, cpus: 4 },
    };
    expect(configChanges(a, b)).toEqual(['Toolchains: — → node', 'Network: "full" → "none"', 'CPUs: 2 → 4']);
    expect(configChanges(a, a)).toEqual([]);
  });
});
