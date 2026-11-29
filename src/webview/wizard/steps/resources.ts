import { DOCKER_ACCESS_BANNER, validPort } from '../../../sandbox/validate';
import { button, card, radioCards, sliderNumber } from '../../shared/components';
import { h, icon, id } from '../../shared/dom';
import type { Ctx, StepModule } from '../context';

export const NETWORK_WARNING = {
  none: "AI tools that call cloud APIs won't work without network access.",
  host: 'The sandbox shares your machine’s network: it can reach services on your localhost, and anything it listens on is reachable from your network. On Docker Desktop (macOS/Windows) this is Docker’s VM, not your machine.',
} as const;

export const SECURITY_GUARANTEES = [
  'Runs as non-root user "dev" — no sudo',
  'All Linux capabilities dropped (--cap-drop=ALL)',
  'no-new-privileges; never --privileged',
  '~/.ssh, ~/.aws, ~/.gnupg, ~/.config, ~/.gitconfig and your home folder are never mounted; the Docker socket only if you enable Docker access',
  'Only the chosen project folder(s) are mounted under /workspaces',
  'Published ports bind to 127.0.0.1 only (unless you choose the host network)',
  'CPU, memory and process limits enforced',
];

let portsEl: HTMLElement | undefined;

function renderPorts(ctx: Ctx) {
  const c = ctx.s.config;
  const pid = id('port');
  const errEl = h('div', { class: 'field-error', role: 'alert' });
  const input = h('input', {
    id: pid,
    class: 'input num',
    type: 'number',
    min: 1,
    max: 65535,
    placeholder: '3000',
    'aria-label': 'Container port',
  }) as HTMLInputElement;
  const add = () => {
    const p = input.valueAsNumber;
    if (!validPort(p)) return (errEl.textContent = 'Enter a port between 1 and 65535.');
    if (!c.ports.includes(p)) c.ports = [...c.ports, p].sort((a, b) => a - b);
    ctx.update();
    renderPorts(ctx);
    (portsEl?.querySelector('input') as HTMLInputElement | null)?.focus();
    return undefined;
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      add();
    }
  });
  const disabled = c.network !== 'full';
  portsEl?.replaceChildren(
    disabled
      ? h(
          'p',
          { class: 'hint' },
          c.network === 'host'
            ? 'Not needed with the host network: anything listening in the sandbox is already on your machine’s ports.'
            : 'Port forwarding is unavailable when the network is disabled.',
        )
      : '',
    h(
      'ul',
      { class: 'list-plain', 'aria-label': 'Forwarded ports' },
      c.ports.length
        ? c.ports.map((p) =>
            h(
              'li',
              null,
              icon('plug'),
              `${p} → 127.0.0.1:${p} (or a free port)`,
              h(
                'button',
                {
                  type: 'button',
                  class: 'icon-btn',
                  'aria-label': `Remove port ${p}`,
                  onclick: () => {
                    c.ports = c.ports.filter((x) => x !== p);
                    ctx.update();
                    renderPorts(ctx);
                  },
                },
                icon('close'),
              ),
            ),
          )
        : h('li', { class: 'hint' }, 'No ports forwarded.'),
    ),
    h(
      'div',
      { class: 'row' },
      h('label', { for: pid, class: 'sr-only' }, 'Container port'),
      input,
      button('Add port', add, { secondary: true, icon: 'add', disabled }),
    ),
    errEl,
  );
}

export const resourcesStep: StepModule = {
  id: 'resources',
  title: 'Resources & Security',
  render(ctx) {
    const c = ctx.s.config;
    const { cpus, memoryGb } = ctx.s.init.host;
    portsEl = h('div');
    const portsCard = card('Forwarded ports', portsEl);
    portsCard.hidden = c.network === 'host';
    const warnText = h('span');
    const warn = h(
      'div',
      { class: 'banner', role: 'status', hidden: c.network === 'full' },
      icon('warning'),
      warnText,
    );
    const setWarn = (n: string) => {
      warn.hidden = n === 'full';
      warnText.textContent = NETWORK_WARNING[n as 'none' | 'host'] ?? '';
    };
    setWarn(c.network);
    const dockerWarn = h(
      'div',
      { class: 'banner', role: 'status', hidden: !c.dockerAccess },
      icon('warning'),
      DOCKER_ACCESS_BANNER,
    );
    const el = h(
      'div',
      null,
      h('h1', { tabindex: '-1' }, 'Resources & Security'),
      card(
        'Limits',
        sliderNumber({
          label: 'CPUs',
          min: 1,
          max: Math.max(1, cpus),
          step: 1,
          value: Math.min(c.resources.cpus, Math.max(1, cpus)),
          onChange: (v) => {
            c.resources.cpus = v;
            ctx.update();
          },
        }),
        sliderNumber({
          label: 'Memory',
          unit: 'GB',
          min: 1,
          max: Math.max(1, memoryGb),
          step: 1,
          value: Math.min(c.resources.memoryGb, Math.max(1, memoryGb)),
          onChange: (v) => {
            c.resources.memoryGb = v;
            ctx.update();
          },
        }),
        sliderNumber({
          label: 'Process limit (PIDs)',
          min: 64,
          max: 8192,
          step: 64,
          value: c.resources.pids,
          onChange: (v) => {
            c.resources.pids = v;
            ctx.update();
          },
        }),
      ),
      card(
        'Network',
        radioCards(
          'Network',
          [
            {
              value: 'full',
              title: 'Full',
              description: 'Internet access (default). Needed by most AI tools.',
              icon: 'globe',
            },
            {
              value: 'none',
              title: 'None',
              description: 'Completely offline (--network none).',
              icon: 'circle-slash',
            },
            {
              value: 'host',
              title: 'Host network',
              description: 'Shares your machine’s network; no ports to open. Less isolated.',
              icon: 'broadcast',
            },
          ],
          c.network,
          (v) => {
            c.network = v;
            setWarn(v);
            portsCard.hidden = v === 'host'; // the sandbox already shares the host's ports
            renderPorts(ctx);
            ctx.update();
          },
        ),
        warn,
      ),
      card(
        'Docker access',
        h(
          'p',
          { class: 'hint' },
          'Lets the sandbox use your machine’s Docker (for example to run and test containers). Off by default.',
        ),
        radioCards(
          'Docker access',
          [
            {
              value: 'off',
              title: 'Off',
              description: 'No access to the host Docker (recommended).',
              icon: 'shield',
            },
            {
              value: 'on',
              title: 'On — dangerous',
              description: 'Mounts the Docker socket.',
              icon: 'warning',
            },
          ],
          c.dockerAccess ? 'on' : 'off',
          (v) => {
            c.dockerAccess = v === 'on';
            dockerWarn.hidden = !c.dockerAccess;
            ctx.update();
          },
        ),
        dockerWarn,
      ),
      portsCard,
      card(
        'Always on',
        h(
          'ul',
          { class: 'bullets', 'aria-label': 'Security guarantees' },
          SECURITY_GUARANTEES.map((g) => h('li', null, icon('pass-filled'), g)),
        ),
      ),
    );
    renderPorts(ctx);
    return el;
  },
  invalid(ctx) {
    const r = ctx.s.config.resources;
    if (!(r.cpus >= 1) || !(r.memoryGb >= 1) || !(r.pids >= 64)) return 'Check the resource limits.';
    if (ctx.s.config.ports.some((p) => !validPort(p))) return 'Invalid port.';
    return undefined;
  },
};
