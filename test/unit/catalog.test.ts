import { beforeEach, describe, expect, it } from 'vitest';
import {
  availableIn,
  CATALOG,
  filterCatalog,
  findEntry,
  parseQuery,
  refOf,
  requiredToolchains,
  resolveClis,
} from '../../src/catalog/catalog';
import { clearCache, dedupe, searchRegistry } from '../../src/catalog/registry';

describe('catalog.json', () => {
  it('has ~20 well-formed entries with unique keys', () => {
    expect(CATALOG.length).toBeGreaterThanOrEqual(20);
    expect(new Set(CATALOG.map((e) => e.key)).size).toBe(CATALOG.length);
    for (const e of CATALOG) {
      expect(e.name && e.description && e.homepage).toBeTruthy();
      if (e.kind === 'extension') expect(e.extensionId).toMatch(/^[a-z0-9-]+\.[a-z0-9-]+$/);
      else expect(e.install).toBeTruthy();
    }
  });
  it('CLIs never use sudo and npm/pipx CLIs declare their toolchain', () => {
    for (const e of CATALOG.filter((x) => x.kind === 'cli')) {
      expect(e.install).not.toMatch(/sudo/);
      if (e.install!.startsWith('npm ')) expect(e.needs).toContain('node');
      if (e.install!.startsWith('pipx ')) expect(e.needs).toContain('python');
    }
  });
});

describe('registry filter', () => {
  it('marks Marketplace-only items unavailable on Open VSX', () => {
    const copilot = CATALOG.find((e) => e.extensionId === 'github.copilot')!;
    expect(availableIn(copilot, 'marketplace')).toBe(true);
    expect(availableIn(copilot, 'openvsx')).toBe(false);
    expect(
      availableIn(
        CATALOG.find((e) => e.kind === 'cli')!,
        'openvsx',
      ),
    ).toBe(true);
  });
});

describe('filtering & query parsing', () => {
  it('parses terms and quoted phrases', () => {
    expect(parseQuery('  Claude  "code cli" ')).toEqual(['claude', 'code cli']);
    expect(parseQuery('')).toEqual([]);
  });
  it('filters by text (all terms) and category', () => {
    expect(filterCatalog(CATALOG, { query: 'claude' }).map((e) => e.key)).toEqual(
      expect.arrayContaining(['claude-code', 'cline', 'claude-code-cli']),
    );
    expect(filterCatalog(CATALOG, { query: 'claude terminal' }).map((e) => e.key)).toEqual([
      'claude-code-cli',
    ]);
    expect(filterCatalog(CATALOG, { category: 'cli' }).every((e) => e.kind === 'cli')).toBe(true);
    expect(filterCatalog(CATALOG, {}).length).toBe(CATALOG.length);
  });
  it('resolves refs, toolchains and CLI installs', () => {
    const cli = CATALOG.find((e) => e.key === 'aider')!;
    expect(refOf(cli)).toEqual({ id: 'aider', kind: 'cli' });
    expect(findEntry({ id: 'Anthropic.Claude-Code', kind: 'extension' })?.name).toBe('Claude Code');
    expect(
      requiredToolchains([
        { id: 'aider', kind: 'cli' },
        { id: 'codex-cli', kind: 'cli' },
      ]).sort(),
    ).toEqual(['node', 'python']);
    expect(resolveClis(['goose', 'nope'])).toEqual([
      expect.objectContaining({ key: 'goose', install: expect.stringContaining('aaif-goose') }),
    ]);
  });
});

describe('live search clients', () => {
  beforeEach(() => clearCache());
  const json = (body: unknown, ok = true) =>
    (async () => ({ ok, status: ok ? 200 : 500, json: async () => body })) as unknown as typeof fetch;

  it('parses Open VSX results and dedupes against the catalog', async () => {
    const f = json({
      extensions: [
        {
          namespace: 'Foo',
          name: 'bar',
          displayName: 'Foo Bar',
          description: 'x',
          files: { icon: 'https://open-vsx.org/i.png' },
        },
        { namespace: 'foo', name: 'bar', displayName: 'dup' },
        { namespace: 'anthropic', name: 'claude-code', displayName: 'Claude Code' },
      ],
    });
    const r = await searchRegistry('openvsx', 'foo', f);
    expect(r.error).toBeUndefined();
    expect(r.items.map((i) => i.extensionId)).toEqual(['foo.bar']);
    expect(r.items[0]).toMatchObject({ iconUrl: 'https://open-vsx.org/i.png', registries: ['openvsx'] });
  });

  it('parses Marketplace results and sends a POST query', async () => {
    let req: RequestInit | undefined;
    const f = (async (_u: string, init: RequestInit) => {
      req = init;
      return {
        ok: true,
        json: async () => ({
          results: [
            {
              extensions: [
                {
                  extensionName: 'baz',
                  displayName: 'Baz',
                  publisher: { publisherName: 'Pub' },
                  versions: [
                    {
                      files: [
                        {
                          assetType: 'Microsoft.VisualStudio.Services.Icons.Small',
                          source: 'https://cdn/x.png',
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        }),
      };
    }) as unknown as typeof fetch;
    const r = await searchRegistry('marketplace', 'baz', f);
    expect(req?.method).toBe('POST');
    expect(JSON.parse(String(req?.body)).filters[0].criteria).toContainEqual({
      filterType: 10,
      value: 'baz',
    });
    expect(r.items[0]).toMatchObject({ extensionId: 'pub.baz', iconUrl: 'https://cdn/x.png' });
  });

  it('caches results', async () => {
    let n = 0;
    const f = (async () => (
      n++,
      { ok: true, json: async () => ({ extensions: [] }) }
    )) as unknown as typeof fetch;
    await searchRegistry('openvsx', 'q', f);
    await searchRegistry('openvsx', 'Q ', f);
    expect(n).toBe(1);
  });

  it('never throws: HTTP errors and timeouts become a hint', async () => {
    expect((await searchRegistry('openvsx', 'x', json({}, false))).error).toBe('registry not reachable');
    const hang = ((_u: string, init: RequestInit) =>
      new Promise((_r, rej) =>
        init.signal!.addEventListener('abort', () =>
          rej(Object.assign(new Error('aborted'), { name: 'AbortError' })),
        ),
      )) as unknown as typeof fetch;
    const { vi } = await import('vitest');
    vi.useFakeTimers();
    const p = searchRegistry('openvsx', 'slow', hang);
    await vi.advanceTimersByTimeAsync(5001);
    expect((await p).error).toBe('request timed out');
    vi.useRealTimers();
  });

  it('empty query does nothing', async () =>
    expect((await searchRegistry('openvsx', '  ')).items).toEqual([]));
  it('dedupe keeps first occurrence', () => {
    const e = {
      key: 'a.b',
      name: 'A',
      kind: 'extension' as const,
      extensionId: 'a.b',
      category: 'chat' as const,
      description: '',
      homepage: '',
      registries: [],
    };
    expect(dedupe([e, { ...e, name: 'B' }], [])).toEqual([e]);
  });
});
