import { describe, expect, it } from 'vitest';
import { generateDockerfile, imageHash, imageTag, type ImageOptions } from '../../src/sandbox/dockerfile';
import { decodeConfig, encodeConfig, labelsFor, migrate } from '../../src/sandbox/labels';
import {
  assertSafe,
  createArgs,
  shellQuote,
  validateFolder,
  workspaceTargets,
} from '../../src/sandbox/runArgs';
import { newConfig, slugify, suggestName, validateConfig, validateName } from '../../src/sandbox/manager';

const base: ImageOptions = {
  ubuntu: '24.04',
  toolchains: [],
  clis: [],
  aptPackages: [],
  uid: 1000,
  gid: 1000,
};
const claude = { key: 'claude-code-cli', install: 'npm install -g @anthropic-ai/claude-code' };
const aider = { key: 'aider', install: 'pipx install aider-chat' };

describe('dockerfile', () => {
  const configs: Record<string, ImageOptions> = {
    minimal: base,
    'node+claude': { ...base, toolchains: ['node'], clis: [claude] },
    'python+aider 22.04': { ...base, ubuntu: '22.04', toolchains: ['python'], clis: [aider] },
    everything: {
      ...base,
      toolchains: ['ruby', 'php', 'dotnet', 'java', 'rust', 'go', 'python', 'node', 'build-essential'],
      clis: [aider, claude],
      aptPackages: ['ripgrep', 'fd-find'],
      uid: 1234,
      gid: 1234,
    },
    'flutter + node': { ...base, toolchains: ['node', 'flutter'] },
    'rust only': { ...base, toolchains: ['rust'] },
  };
  for (const [name, o] of Object.entries(configs))
    it(`snapshot: ${name}`, () => expect(generateDockerfile(o)).toMatchSnapshot());

  it('flutter is installed as dev and only touches the image when selected', () => {
    const d = generateDockerfile({ ...base, toolchains: ['flutter'] });
    expect(d).toContain('libgtk-3-dev');
    expect(d.indexOf('USER dev')).toBeLessThan(d.indexOf('git clone --depth 1 --branch 3.50.1'));
    expect(d).toContain('/opt/dev-tools/flutter/bin');
    expect(d).toContain('FLUTTER_SUPPRESS_ANALYTICS=true');
    const plain = generateDockerfile({ ...base, toolchains: ['node'] });
    expect(plain).not.toMatch(/flutter|pub-cache/i);
  });

  it('runs as non-root and never adds sudo', () => {
    const d = generateDockerfile(configs.everything);
    expect(d).toContain('USER dev');
    expect(d).not.toMatch(/install[^\n]*\bsudo\b|sudoers/);
    expect(d.trim().endsWith('CMD ["sleep", "infinity"]')).toBe(true);
    expect(d).toContain('AI_SANDBOX=1');
  });

  it('installs CLIs after switching to dev', () => {
    const d = generateDockerfile(configs['node+claude']);
    expect(d.indexOf('USER dev')).toBeLessThan(d.indexOf('npm install -g @anthropic-ai/claude-code'));
    expect(d.indexOf('nodejs.org')).toBeLessThan(d.indexOf('USER dev'));
  });

  it('installs the docker CLI only for docker-access sandboxes', () => {
    expect(generateDockerfile({ ...base, docker: true })).toContain('docker-ce-cli');
    expect(generateDockerfile(base)).not.toMatch(/docker-ce-cli|docker\.com/);
  });

  it('is deterministic regardless of input order', () => {
    const a = {
      ...base,
      toolchains: ['go', 'node'] as const,
      clis: [claude, aider],
      aptPackages: ['b', 'a', 'a'],
    };
    const b = {
      ...base,
      toolchains: ['node', 'go'] as const,
      clis: [aider, claude],
      aptPackages: ['a', 'b'],
    };
    expect(generateDockerfile({ ...a, toolchains: [...a.toolchains] })).toBe(
      generateDockerfile({ ...b, toolchains: [...b.toolchains] }),
    );
    expect(imageHash({ ...a, toolchains: [...a.toolchains] })).toBe(
      imageHash({ ...b, toolchains: [...b.toolchains] }),
    );
  });

  it('hash changes with uid and toolchains; tag format', () => {
    expect(imageHash(base)).not.toBe(imageHash({ ...base, uid: 1001 }));
    expect(imageHash(base)).not.toBe(imageHash({ ...base, toolchains: ['node'] }));
    expect(imageTag(base)).toMatch(/^ai-sandbox\/24\.04-[0-9a-f]{12}$/);
  });

  it('rejects malicious apt package names', () => {
    expect(() => generateDockerfile({ ...base, aptPackages: ['curl; rm -rf /'] })).toThrow(
      /Invalid apt package/,
    );
  });
});

describe('labels', () => {
  it('round-trips config', () => {
    const c = newConfig({ name: 'demo', folders: ['/home/u/demo'] });
    expect(decodeConfig(encodeConfig(c))).toEqual(c);
    expect(labelsFor(c)['ai-sandbox']).toBe('1');
    expect(labelsFor(c)['ai-sandbox.name']).toBe('demo');
  });
  it('repairs duplicated toolchains, tools and ports from older configs', () => {
    const dup = newConfig({
      name: 'demo',
      folders: ['/p'],
      toolchains: ['node', 'python', 'node', 'python', 'node'],
      ports: [3000, 3000],
      aiTools: [
        { id: 'aider', kind: 'cli' },
        { id: 'aider', kind: 'cli' },
      ],
    });
    const fixed = decodeConfig(encodeConfig(dup))!;
    expect(fixed.toolchains).toEqual(['node', 'python']);
    expect(fixed.ports).toEqual([3000]);
    expect(fixed.aiTools).toEqual([{ id: 'aider', kind: 'cli' }]);
  });

  it('ignores garbage and unknown schema versions', () => {
    expect(decodeConfig('not base64 json')).toBeUndefined();
    expect(migrate({ schemaVersion: 99, id: 'x', name: 'y', folders: [] })).toBeUndefined();
  });
});

describe('runArgs', () => {
  const cfg = newConfig({
    name: 'demo',
    folders: ['/home/u/projects/app', '/home/u/other/app'],
    mode: 'shared',
    ports: [3000],
    env: { FOO: 'bar' },
  });
  const args = createArgs({ config: cfg, image: 'img', ports: [{ container: 3000, host: 3001 }] });
  const joined = args.join(' ');

  it('always has the security defaults', () => {
    expect(args).toContain('--cap-drop=ALL');
    expect(args).toContain('--security-opt=no-new-privileges');
    expect(args).toContain('--cpus=2');
    expect(args).toContain('--memory=4g');
    expect(args).toContain('--pids-limit=512');
    expect(args).toContain('dev');
  });

  it('never contains forbidden mounts or flags', () => {
    for (const bad of [
      '--privileged',
      'docker.sock',
      '.ssh',
      '.aws',
      '.gnupg',
      '.config',
      '.gitconfig',
      '--cap-add',
      '-v',
    ]) {
      expect(args).not.toContain(bad);
      for (const m of args.filter((a) => a.startsWith('type='))) expect(m).not.toContain(bad);
    }
    expect(joined).not.toMatch(/src=\/home\/u,/);
    expect(joined).not.toMatch(/privileged|docker\.sock|cap-add/);
  });

  it('mounts only the chosen folders with unique targets', () => {
    expect(args).toContain('type=bind,src=/home/u/projects/app,dst=/workspaces/app');
    expect(args).toContain('type=bind,src=/home/u/other/app,dst=/workspaces/app-2');
    expect(args).toContain('type=volume,src=ai-sandbox-demo-home,dst=/home/dev');
    expect(args.filter((a) => a.startsWith('type=bind')).length).toBe(2);
  });

  it('binds ports to 127.0.0.1 only and drops them for network none', () => {
    expect(args).toContain('127.0.0.1:3001:3000');
    const none = createArgs({
      config: { ...cfg, network: 'none' },
      image: 'img',
      ports: [{ container: 3000, host: 3000 }],
    });
    expect(none).toContain('--network=none');
    expect(none).not.toContain('-p');
  });

  it('host network is opt-in: no -p, still locked down, and only allowed when requested', () => {
    const host = createArgs({
      config: { ...cfg, network: 'host' },
      image: 'img',
      ports: [{ container: 3000, host: 3000 }],
    });
    expect(host).toContain('--network=host');
    expect(host).not.toContain('-p');
    for (const keep of ['--cap-drop=ALL', '--security-opt=no-new-privileges', '--user'])
      expect(host).toContain(keep);
    expect(args).not.toContain('--network=host');
    expect(() => assertSafe([...host])).toThrow(); // not allowed unless the config asked for it
    expect(() => assertSafe([...host], { allowHostNetwork: true })).not.toThrow();
  });

  it('docker access is opt-in and only mounts the one requested socket', () => {
    expect(joined).not.toContain('docker.sock');
    expect(() => createArgs({ config: { ...cfg, dockerAccess: true }, image: 'img', ports: [] })).toThrow(
      /socket path/,
    );
    const on = createArgs({
      config: { ...cfg, dockerAccess: true },
      image: 'img',
      ports: [],
      dockerSocket: { path: '/var/run/docker.sock', gid: 998 },
    });
    expect(on).toContain('type=bind,src=/var/run/docker.sock,dst=/var/run/docker.sock');
    expect(on).toContain('--group-add');
    expect(on).toContain('998');
    for (const keep of ['--cap-drop=ALL', '--security-opt=no-new-privileges', '--user'])
      expect(on).toContain(keep);
    expect(on).not.toContain('--privileged');
    expect(() => assertSafe([...on])).toThrow(/unsafe/); // refused unless the config asked for it
    expect(() =>
      assertSafe([...on, '--mount', 'type=bind,src=/var/run/docker.sock,dst=/x'], {
        dockerSocketMount: 'type=bind,src=/var/run/docker.sock,dst=/var/run/docker.sock',
      }),
    ).toThrow();
  });

  it('assertSafe rejects dangerous args', () => {
    const ok = ['--cap-drop=ALL', '--security-opt=no-new-privileges'];
    expect(() => assertSafe([...ok, '--privileged'])).toThrow();
    expect(() => assertSafe([...ok, '--mount', 'type=bind,src=/var/run/docker.sock,dst=/x'])).toThrow();
    expect(() => assertSafe([...ok, '-p', '0.0.0.0:80:80'])).toThrow();
    expect(() => assertSafe([...ok, '--network=host'])).toThrow();
    expect(() => assertSafe(['--privileged=false'])).toThrow();
  });

  it('workspaceTargets handles windows paths', () => {
    expect(workspaceTargets(['C:\\Users\\me\\My App', 'D:\\x\\My App'])).toEqual([
      '/workspaces/My-App',
      '/workspaces/My-App-2',
    ]);
  });

  it('the home volume follows the config, so a renamed sandbox keeps its volume', () => {
    expect(args).toContain('type=volume,src=ai-sandbox-demo-home,dst=/home/dev');
    const renamed = createArgs({
      config: { ...cfg, name: 'new-name', homeVolume: 'ai-sandbox-demo-home' },
      image: 'img',
      ports: [],
    });
    expect(renamed).toContain('type=volume,src=ai-sandbox-demo-home,dst=/home/dev');
    expect(renamed).toContain('ai-sandbox-new-name');
  });

  it('shellQuote', () => expect(shellQuote(['echo', "it's", 'a b'])).toBe(`echo 'it'\\''s' 'a b'`));
});

describe('validateFolder', () => {
  const home = '/home/u';
  it.each([
    ['/', /root/],
    ['/home/u', /home folder/],
    ['/home', /contains your home/],
    ['/home/u/.ssh', /\.ssh/],
    ['/home/u/.config/Code', /\.config/],
    ['/home/u/.aws', /\.aws/],
    ['/var/run/docker.sock', /socket/],
    ['relative/path', /absolute/],
    ['/home/u/p,dst=/etc', /commas/],
    ['/home/u/"q"', /quotes/],
  ])('rejects %s', (f, re) => expect(validateFolder(f, home, 'linux')).toMatch(re));
  it('accepts project folders', () => {
    expect(validateFolder('/home/u/projects/app', home, 'linux')).toBeUndefined();
    expect(validateFolder('/run/media/u/usb/project', home, 'linux')).toBeUndefined();
  });
  it('handles windows', () => {
    expect(validateFolder('C:\\Users\\Me', 'C:\\Users\\me', 'win32')).toMatch(/home folder/);
    expect(validateFolder('C:\\Users\\me\\.ssh', 'C:\\Users\\me', 'win32')).toMatch(/\.ssh/);
    expect(validateFolder('C:\\Users\\me\\code\\app', 'C:\\Users\\me', 'win32')).toBeUndefined();
  });
});

describe('names', () => {
  it('validates', () => {
    expect(validateName('ok-name')).toBeUndefined();
    expect(validateName('a')).toMatch(/2–40/);
    expect(validateName('Bad_Name')).toMatch(/lowercase/);
    expect(validateName('-x-')).toMatch(/lowercase/);
    expect(validateName('dup', ['dup'])).toMatch(/exists/);
  });
  it('slugifies and suggests unique names', () => {
    expect(slugify('My Cool_App!')).toBe('my-cool-app');
    expect(slugify('é')).toMatch(/^sandbox/);
    expect(suggestName('/home/u/My App', ['my-app'])).toBe('my-app-2');
  });
  it('validateConfig collects errors', () => {
    const e = validateConfig(newConfig({ name: 'x', folders: [] }), [], '/home/u', 'linux');
    expect(Object.keys(e).sort()).toEqual(['folders', 'name']);
    expect(
      validateConfig(newConfig({ name: 'good', folders: ['/home/u/p'] }), [], '/home/u', 'linux'),
    ).toEqual({});
  });
});
