import { NETWORK_LABEL } from '../../../sandbox/validate';
import { findEntry } from '../../../catalog/catalog';
import { codeBlock, card } from '../../shared/components';
import { h, icon } from '../../shared/dom';
import type { HostToWizard } from '../../shared/protocol';
import type { Ctx, StepModule } from '../context';
import { TOOLCHAIN_INFO } from './environment';

let dockerfileBlock: ReturnType<typeof codeBlock> | undefined;
let commandBlock: ReturnType<typeof codeBlock> | undefined;
let changesEl: HTMLElement | undefined;

export function onPreview(ctx: Ctx, m: Extract<HostToWizard, { type: 'preview' }>) {
  dockerfileBlock?.set(m.dockerfile);
  commandBlock?.set(m.command);
  if (changesEl && ctx.isEdit) {
    changesEl.replaceChildren(
      m.changes?.length
        ? h(
            'div',
            { class: 'banner', role: 'status' },
            icon('warning'),
            h(
              'div',
              null,
              h('strong', null, 'Rebuild required. '),
              'The image and container are recreated; your home volume (AI logins, history) is kept.',
              h(
                'ul',
                null,
                m.changes.map((c) => h('li', null, c)),
              ),
            ),
          )
        : h(
            'div',
            { class: 'banner', role: 'status' },
            icon('info'),
            'No changes — rebuilding will recreate the container with the same settings.',
          ),
    );
  }
}

function section(ctx: Ctx, title: string, step: number, rows: [string, string | Node][]) {
  return card(
    null,
    h(
      'h2',
      { class: 'card-title' },
      title,
      h('span', { class: 'spacer' }),
      h(
        'vscode-button',
        { secondary: true, icon: 'edit', 'aria-label': `Edit ${title}`, onclick: () => ctx.goTo(step) },
        'Edit',
      ),
    ),
    h(
      'dl',
      { class: 'summary' },
      rows.flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]),
    ),
  );
}

export const reviewStep: StepModule = {
  id: 'review',
  title: 'Review',
  render(ctx) {
    const c = ctx.s.config;
    const name = (id: string, kind: 'cli' | 'extension') =>
      ctx.s.toolNames?.[id] ?? findEntry({ id, kind }, ctx.s.init.catalog)?.name ?? id;
    dockerfileBlock = codeBlock('Generating…', (t) => ctx.post({ type: 'copy', text: t }), 'Dockerfile');
    commandBlock = codeBlock(
      'Generating…',
      (t) => ctx.post({ type: 'copy', text: t }),
      'docker create command',
    );
    changesEl = h('div');
    return h(
      'div',
      null,
      h('h1', { tabindex: '-1' }, 'Review'),
      changesEl,
      section(ctx, 'Projects folder', 1, [
        ['Name', c.name],
        [
          'Folder',
          h(
            'div',
            null,
            c.folders.map((f) => h('div', { class: 'mono' }, f)),
          ),
        ],
      ]),
      section(ctx, 'Environment', 2, [
        ['Ubuntu', `${c.ubuntu} LTS`],
        ['Toolchains', c.toolchains.map((t) => TOOLCHAIN_INFO[t].title).join(', ') || 'None'],
        ['Extra apt packages', c.extraAptPackages.join(', ') || 'None'],
      ]),
      section(ctx, 'AI tools', 3, [
        [
          'Extensions',
          c.aiTools
            .filter((t) => t.kind === 'extension')
            .map((t) => name(t.id, 'extension'))
            .join(', ') || 'None',
        ],
        [
          'CLI agents',
          c.aiTools
            .filter((t) => t.kind === 'cli')
            .map((t) => name(t.id, 'cli'))
            .join(', ') || 'None',
        ],
      ]),
      section(ctx, 'Resources & Security', 4, [
        ['Limits', `${c.resources.cpus} CPU · ${c.resources.memoryGb} GB memory · ${c.resources.pids} PIDs`],
        ['Network', NETWORK_LABEL[c.network]],
        ['Docker access', c.dockerAccess ? 'ON — host Docker is reachable' : 'Off'],
        ...(c.network === 'host'
          ? []
          : ([['Ports', c.ports.length ? c.ports.join(', ') : 'None']] as [string, string][])),
        [
          'Editor connection',
          ctx.s.init.editor.builtIn
            ? 'Built-in connection'
            : (ctx.s.init.editor.devContainers ?? 'Not set up yet — Open in Editor will offer to enable it'),
        ],
      ]),
      h(
        'vscode-collapsible',
        { heading: 'Generated Dockerfile' },
        h('div', { class: 'collapsible-body' }, dockerfileBlock.el),
      ),
      h(
        'vscode-collapsible',
        { heading: 'docker create command' },
        h('div', { class: 'collapsible-body' }, commandBlock.el),
      ),
    );
  },
  onEnter(ctx) {
    ctx.post({ type: 'preview', config: ctx.s.config });
  },
};
