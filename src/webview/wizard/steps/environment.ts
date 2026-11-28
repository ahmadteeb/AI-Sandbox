import type { Toolchain } from '../../../sandbox/types';
import { validAptPackage } from '../../../sandbox/validate';
import { card, radioCards, tagInput, toggleCards } from '../../shared/components';
import { h } from '../../shared/dom';
import type { StepModule } from '../context';

export const TOOLCHAIN_INFO: Record<Toolchain, { title: string; note: string; icon: string }> = {
  node: { title: 'Node.js', note: 'v22 LTS (official tarball) + npm', icon: 'symbol-event' },
  python: { title: 'Python', note: 'python3, pip, venv, pipx', icon: 'symbol-namespace' },
  go: { title: 'Go', note: 'Go 1.23 (official tarball)', icon: 'symbol-interface' },
  rust: { title: 'Rust', note: 'rustup, stable 1.83 (as dev)', icon: 'gear' },
  java: { title: 'Java', note: 'Eclipse Temurin JDK 21', icon: 'coffee' },
  dotnet: { title: '.NET', note: '.NET SDK 8.0', icon: 'symbol-class' },
  php: { title: 'PHP', note: 'php-cli + Composer', icon: 'symbol-method' },
  ruby: { title: 'Ruby', note: 'ruby-full (apt)', icon: 'ruby' },
  'build-essential': { title: 'Build essentials', note: 'gcc, make, pkg-config', icon: 'tools' },
};

export const environmentStep: StepModule = {
  id: 'environment',
  title: 'Environment',
  render(ctx) {
    const c = ctx.s.config;
    const selected = new Set<string>(c.toolchains);
    return h(
      'div',
      null,
      h('h1', { tabindex: '-1' }, 'Environment'),
      h(
        'p',
        { class: 'lead' },
        'Choose the base image and the toolchains to build into it. Nothing is preinstalled.',
      ),
      ctx.s.notes.length
        ? h(
            'div',
            { class: 'banner', role: 'status' },
            h('span', { class: 'codicon codicon-info' }),
            ctx.s.notes.join(' '),
          )
        : null,
      card(
        'Ubuntu version',
        radioCards(
          'Ubuntu version',
          [
            {
              value: '24.04',
              title: 'Ubuntu 24.04 LTS',
              description: 'Noble Numbat',
              badge: 'Recommended',
              icon: 'vm',
            },
            { value: '22.04', title: 'Ubuntu 22.04 LTS', description: 'Jammy Jellyfish', icon: 'vm' },
          ],
          c.ubuntu,
          (v) => {
            c.ubuntu = v;
            ctx.update();
          },
        ),
      ),
      card(
        'Toolchains',
        toggleCards(
          'Toolchains',
          (Object.keys(TOOLCHAIN_INFO) as Toolchain[]).map((t) => ({
            id: t,
            title: TOOLCHAIN_INFO[t].title,
            subtitle: TOOLCHAIN_INFO[t].note,
            icon: TOOLCHAIN_INFO[t].icon,
          })),
          selected,
          (id, on) => {
            const t = id as Toolchain;
            c.toolchains = on ? [...c.toolchains, t] : c.toolchains.filter((x) => x !== t);
            ctx.update();
          },
        ),
      ),
      card(
        null,
        tagInput(
          'Extra apt packages',
          c.extraAptPackages,
          (v) => (validAptPackage(v) ? undefined : `"${v}" is not a valid apt package name.`),
          (v) => {
            c.extraAptPackages = v;
            ctx.update();
          },
          'e.g. ripgrep, press Enter',
        ),
      ),
    );
  },
  invalid: (ctx) =>
    ctx.s.config.extraAptPackages.find((p) => !validAptPackage(p)) && 'Fix the invalid apt package names.',
};
