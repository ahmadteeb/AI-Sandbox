import { describe, expect, it } from 'vitest';
import { notesFor } from '../../scripts/release-notes.mjs';
import { isNewer, latestRelease, parseVersion, repoOf } from '../../src/update';

describe('versions', () => {
  it('parses tags and versions', () => {
    expect(parseVersion('v1.2.3')?.nums).toEqual([1, 2, 3]);
    expect(parseVersion('1.2.3-beta.1')?.pre).toBe('beta.1');
    expect(parseVersion('1.2')).toBeUndefined();
    expect(parseVersion('latest')).toBeUndefined();
  });
  it.each([
    ['1.0.1', '1.0.0', true],
    ['1.1.0', '1.0.9', true],
    ['2.0.0', '1.99.99', true],
    ['1.0.0', '1.0.0', false],
    ['1.0.0', '1.0.1', false],
    ['1.0.0', '1.0.0-beta.1', true], // a release is newer than its own pre-release
    ['1.0.0-beta.1', '1.0.0', false],
    ['1.0.0-beta.2', '1.0.0-beta.1', true],
    ['1.0.0-beta.10', '1.0.0-beta.2', true],
    ['garbage', '1.0.0', false],
    ['1.0.0', 'garbage', false],
  ])('isNewer(%s, %s) = %s', (a, b, want) => expect(isNewer(a, b)).toBe(want));
  it('finds the repo from package.json repository urls', () => {
    expect(repoOf('https://github.com/ahmadteeb/ai-sandbox')).toBe('ahmadteeb/ai-sandbox');
    expect(repoOf('git+https://github.com/ahmadteeb/ai-sandbox.git')).toBe('ahmadteeb/ai-sandbox');
    expect(repoOf('https://example.com/x/y')).toBeUndefined();
    expect(repoOf(undefined)).toBeUndefined();
  });
});

describe('latestRelease', () => {
  const reply = (status: number, body?: unknown) =>
    (async () => ({ ok: status < 400, status, json: async () => body })) as unknown as typeof fetch;
  it('reads the latest release', async () => {
    expect(
      await latestRelease(
        'a/b',
        reply(200, { tag_name: 'v1.2.3', html_url: 'https://github.com/a/b/releases/tag/v1.2.3' }),
      ),
    ).toEqual({
      version: '1.2.3',
      url: 'https://github.com/a/b/releases/tag/v1.2.3',
    });
  });
  it('no release yet is not an error', async () =>
    expect(await latestRelease('a/b', reply(404))).toBeUndefined());
  it('HTTP errors throw so a manual check can say so', async () => {
    await expect(latestRelease('a/b', reply(403))).rejects.toThrow(/403/);
  });
});

describe('release notes', () => {
  const log = '# Changelog\n\n## 1.1.0\n\n- B\n- C\n\n## [1.0.0]\n\n- A\n';
  it('extracts one version section', () => {
    expect(notesFor(log, '1.1.0')).toBe('- B\n- C');
    expect(notesFor(log, '1.0.0')).toBe('- A');
    expect(notesFor(log, '9.9.9')).toBe('');
  });
});
