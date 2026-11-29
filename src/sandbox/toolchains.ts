import type { Toolchain } from './types';

export const TOOLCHAIN_INFO: Record<Toolchain, { title: string; note: string; icon: string }> = {
  node: { title: 'Node.js', note: 'v22 LTS (official tarball) + npm', icon: 'symbol-event' },
  python: { title: 'Python', note: 'python3, pip, venv, pipx', icon: 'symbol-namespace' },
  go: { title: 'Go', note: 'Go 1.23 (official tarball)', icon: 'symbol-interface' },
  rust: { title: 'Rust', note: 'rustup, stable 1.83 (as dev)', icon: 'gear' },
  java: { title: 'Java', note: 'Eclipse Temurin JDK 21', icon: 'coffee' },
  dotnet: { title: '.NET', note: '.NET SDK 8.0', icon: 'symbol-class' },
  php: { title: 'PHP', note: 'php-cli + Composer', icon: 'symbol-method' },
  ruby: { title: 'Ruby', note: 'ruby-full (apt)', icon: 'ruby' },
  flutter: {
    title: 'Flutter',
    note: 'Flutter 3.50 stable + Dart (Linux desktop & web builds)',
    icon: 'device-mobile',
  },
  'build-essential': { title: 'Build essentials', note: 'gcc, make, pkg-config', icon: 'tools' },
};
