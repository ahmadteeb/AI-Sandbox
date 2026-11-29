import { TOOLCHAIN_INFO } from '../../../sandbox/toolchains';
import type { Toolchain } from '../../../sandbox/types';
import { validAptPackage } from '../../../sandbox/validate';
import { card, radioCards, tagInput, toggleCards } from '../../shared/components';
import { h } from '../../shared/dom';
import type { StepModule } from '../context';

export { TOOLCHAIN_INFO };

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
            c.toolchains = on ? [...new Set([...c.toolchains, t])] : c.toolchains.filter((x) => x !== t);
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
      card(
        null,
        tagInput(
          'Environment variables',
          Object.entries(c.env).map(([k, v]) => `${k}=${v}`),
          (v) =>
            /^[A-Za-z_][A-Za-z0-9_]*=\S*$/.test(v)
              ? undefined
              : `"${v}" must look like NAME=value (no spaces).`,
          (v) => {
            c.env = Object.fromEntries(
              v.map((e) => [e.slice(0, e.indexOf('=')), e.slice(e.indexOf('=') + 1)]),
            );
            ctx.update();
          },
          'e.g. NODE_ENV=development, press Enter',
        ),
        h(
          'small',
          { class: 'hint' },
          'Set in every shell and process in the sandbox. Stored unencrypted in the container configuration, so do not put secrets here; sign in to your AI tools inside the sandbox instead.',
        ),
      ),
    );
  },
  invalid: (ctx) =>
    ctx.s.config.extraAptPackages.find((p) => !validAptPackage(p)) && 'Fix the invalid apt package names.',
};
