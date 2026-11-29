import { describe, expect, it } from 'vitest';
import {
  addProposedApi,
  archOf,
  authorityFor,
  downloadUrl,
  nameFromAuthority,
  type Product,
} from '../../src/editor/remoteServer';

const codium: Product = {
  version: '1.135.06055',
  commit: 'abc',
  quality: 'stable',
  nameShort: 'VSCodium',
  serverApplicationName: 'codium-server',
  serverDownloadUrlTemplate:
    'https://github.com/VSCodium/vscodium/releases/download/${version}/vscodium-reh-${os}-${arch}-${version}.tar.gz',
};

describe('remote server helpers', () => {
  it('authority round-trips and rejects others', () => {
    expect(nameFromAuthority(authorityFor('my-app'))).toBe('my-app');
    expect(nameFromAuthority('attached-container+6162')).toBeUndefined();
    expect(nameFromAuthority('ai-sandbox+Bad_Name')).toBeUndefined();
  });
  it('builds the download url from the editor template', () => {
    expect(downloadUrl(codium, 'x64')).toBe(
      'https://github.com/VSCodium/vscodium/releases/download/1.135.06055/vscodium-reh-linux-x64-1.135.06055.tar.gz',
    );
    expect(() => downloadUrl({ version: '1', commit: 'c', nameShort: 'X' }, 'x64')).toThrow(
      /does not publish a remote server/,
    );
  });
  it('maps cpu architectures', () => {
    expect(archOf('x86_64\n')).toBe('x64');
    expect(archOf('aarch64')).toBe('arm64');
    expect(() => archOf('riscv64')).toThrow();
  });
});

describe('addProposedApi (argv.json, JSON with comments)', () => {
  const id = 'ahmadteeb.ai-sandbox';
  it('appends to an existing array', () => {
    const out = addProposedApi('{\n  "enable-proposed-api": [\n    "aergic.artizo-vscodium"\n  ]\n}', id);
    expect(JSON.parse(out)['enable-proposed-api']).toEqual([id, 'aergic.artizo-vscodium']);
  });
  it('is idempotent', () => {
    const once = addProposedApi('{\n  "enable-proposed-api": []\n}', id);
    expect(addProposedApi(once, id)).toBe(once);
  });
  it('adds the property after a last entry and comments, adding the comma', () => {
    const out = addProposedApi('{\n  // comment\n  "enable-crash-reporter": false\n  // trailing\n}\n', id);
    expect(JSON.parse(out.replace(/^\s*\/\/.*$/gm, ''))).toEqual({
      'enable-crash-reporter': false,
      'enable-proposed-api': [id],
    });
  });
  it('works on an empty object and an empty file', () => {
    expect(JSON.parse(addProposedApi('{}', id))['enable-proposed-api']).toEqual([id]);
    expect(JSON.parse(addProposedApi('', id))['enable-proposed-api']).toEqual([id]);
  });
});
