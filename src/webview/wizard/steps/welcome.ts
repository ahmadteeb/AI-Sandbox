import type { DockerStatus } from '../../../docker/detect';
import { button, card, checkList } from '../../shared/components';
import { h, icon } from '../../shared/dom';
import type { Ctx, StepModule } from '../context';

function dockerChecks(d: DockerStatus) {
  const installed = d.state !== 'not-installed';
  const running = d.state === 'ready';
  return [
    {
      ok: installed,
      label: 'Docker CLI found',
      detail: installed
        ? ('clientVersion' in d && d.clientVersion) || undefined
        : 'Install Docker to continue',
    },
    {
      ok: running,
      label: 'Docker daemon running',
      detail: running
        ? undefined
        : d.state === 'permission-denied'
          ? d.hint
          : installed
            ? 'Start Docker Desktop / the docker service'
            : undefined,
    },
    {
      ok: running,
      label: 'Docker version',
      detail: d.state === 'ready' ? `Engine ${d.serverVersion} · ${d.os}/${d.arch}` : undefined,
    },
  ];
}

let checksEl: HTMLElement | undefined;
let actionsEl: HTMLElement | undefined;

function renderChecks(ctx: Ctx) {
  const { docker, editor } = ctx.s.init;
  const editorDetail = `${editor.appName} · ${editor.registry === 'marketplace' ? 'Marketplace' : 'Open VSX'} · ${
    editor.devContainers
      ? 'Dev Containers found'
      : 'Dev Containers extension not found — install one to open sandboxes in the editor'
  }`;
  checksEl?.replaceChildren(
    checkList(
      [
        ...dockerChecks(docker),
        { ok: editor.devContainers ? true : 'warn', label: 'Editor detected', detail: editorDetail },
      ],
      'Environment checks',
    ),
  );
  actionsEl?.replaceChildren(
    button('Check again', () => ctx.post({ type: 'checkDocker' }), { secondary: true, icon: 'refresh' }),
    docker.state === 'not-installed'
      ? button('Install Docker', () => ctx.post({ type: 'installDocker' }), { icon: 'link-external' })
      : '',
    docker.state === 'daemon-down'
      ? button('Start Docker', () => ctx.post({ type: 'startDocker' }), { icon: 'play' })
      : '',
  );
}

export function onDocker(ctx: Ctx, docker: DockerStatus) {
  ctx.s.init.docker = docker;
  renderChecks(ctx);
  ctx.update();
}

export const welcomeStep: StepModule = {
  id: 'welcome',
  title: 'Welcome',
  render(ctx) {
    checksEl = h('div', { 'aria-live': 'polite' });
    actionsEl = h('div', { class: 'actions' });
    const el = h(
      'div',
      null,
      h('h1', { tabindex: '-1' }, ctx.isEdit ? `Edit sandbox “${ctx.s.config.name}”` : 'New AI Sandbox'),
      h(
        'p',
        { class: 'lead' },
        'Run AI extensions and CLI agents inside an isolated Docker container instead of on your machine.',
      ),
      card('Environment', checksEl, actionsEl),
      card(
        'How isolation works',
        h(
          'ul',
          { class: 'bullets' },
          h(
            'li',
            null,
            icon('folder'),
            h(
              'span',
              null,
              h('strong', null, 'Only your project folder is shared. '),
              'The rest of your disk, SSH keys and cloud credentials stay invisible.',
            ),
          ),
          h(
            'li',
            null,
            icon('shield'),
            h(
              'span',
              null,
              h('strong', null, 'Locked-down container. '),
              'Non-root user, all Linux capabilities dropped, no Docker socket, CPU/memory limits.',
            ),
          ),
          h(
            'li',
            null,
            icon('key'),
            h(
              'span',
              null,
              h('strong', null, 'Separate AI logins. '),
              'Sign-ins live in a per-sandbox volume and are never shared with your host.',
            ),
          ),
        ),
      ),
    );
    renderChecks(ctx);
    return el;
  },
  invalid: (ctx) => (ctx.s.init.docker.state === 'ready' ? undefined : 'Docker must be running to continue.'),
};
