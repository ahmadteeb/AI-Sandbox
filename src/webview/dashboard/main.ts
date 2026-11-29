import '@vscode-elements/elements/dist/main.js';
import { availableIn } from '../../catalog/catalog';
import { bridge } from '../shared/bridge';
import { badge, button, card, codeBlock, emptyState, radioCards, sliderNumber } from '../shared/components';
import { clear, h, icon } from '../shared/dom';
import type { DashboardData, DashboardToHost, HostToDashboard, StatsSample } from '../shared/protocol';
import type { SandboxConfig } from '../../sandbox/types';
import { DOCKER_ACCESS_BANNER, NETWORK_LABEL, validPort, workspaceTargets } from '../../sandbox/validate';

type Tab = 'overview' | 'resources' | 'tools' | 'logs' | 'settings';
const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'resources', label: 'Resources' },
  { id: 'tools', label: 'AI Tools' },
  { id: 'logs', label: 'Logs' },
  { id: 'settings', label: 'Settings' },
];

interface UiState {
  tab: Tab;
  follow: boolean;
}

const vs = bridge<HostToDashboard, DashboardToHost, UiState>();
const ui: UiState = vs.getState() ?? { tab: 'overview', follow: false };
const app = document.getElementById('app')!;
let data: DashboardData | undefined;
let draft: SandboxConfig | undefined;
let busy: string | undefined;
const samples: StatsSample[] = [];
const logLines: string[] = [];

const header = h('header', { class: 'dash-header' });
const tabsHost = h('div');
const live = h('div', { class: 'sr-only', 'aria-live': 'polite' });
app.append(h('div', { class: 'dash' }, header, tabsHost, live));

const panels: Partial<Record<Tab, HTMLElement>> = {};
let statsEl: HTMLElement | undefined;
let logEl: HTMLPreElement | undefined;

function act(action: Extract<DashboardToHost, { type: 'action' }>['action']) {
  return () => vs.post({ type: 'action', action });
}

function renderHeader() {
  if (!data) return;
  const running = data.state === 'running';
  clear(
    header,
    icon('vm'),
    h('h1', null, data.config.name),
    h('span', { class: `pill pill-${data.state}`, role: 'status' }, busy ?? data.state),
    h('span', { class: 'spacer' }),
    h(
      'div',
      { class: 'actions', role: 'toolbar', 'aria-label': 'Sandbox actions' },
      button('Open', act('open'), { icon: 'remote', disabled: !!busy }),
      button('Terminal', act('terminal'), { secondary: true, icon: 'terminal', disabled: !!busy }),
      running
        ? button('Stop', act('stop'), { secondary: true, icon: 'debug-stop', disabled: !!busy })
        : button('Start', act('start'), { secondary: true, icon: 'debug-start', disabled: !!busy }),
      button('Edit', act('edit'), { secondary: true, icon: 'edit', disabled: !!busy }),
      button('Rebuild', act('rebuild'), { secondary: true, icon: 'tools', disabled: !!busy }),
    ),
  );
}

function dl(rows: [string, string | Node][]) {
  return h(
    'dl',
    { class: 'summary' },
    rows.flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]),
  );
}

function overview(d: DashboardData) {
  const c = d.config;
  const targets = workspaceTargets(c.folders);
  return h(
    'div',
    null,
    d.error ? h('div', { class: 'error-state', role: 'alert' }, icon('error'), d.error) : null,
    card(
      'Sandbox',
      dl([
        ['Container', h('span', { class: 'mono' }, d.containerName)],
        ['Image', h('span', { class: 'mono' }, d.image ?? '—')],
        ['Created', new Date(c.createdAt).toLocaleString()],
        ['Ubuntu', `${c.ubuntu} LTS`],
        ['Toolchains', c.toolchains.join(', ') || 'None'],
        ['Network', NETWORK_LABEL[c.network]],
        ['Docker access', c.dockerAccess ? 'ON — host Docker is reachable' : 'Off'],
        ['Editor mode', d.editorMode],
      ]),
    ),
    card(
      'Projects',
      d.projects.length
        ? h(
            'ul',
            { class: 'list-plain', 'aria-label': 'Projects' },
            d.projects.map((name) =>
              h(
                'li',
                null,
                icon('folder'),
                h('strong', null, name),
                h('span', { class: 'mono hint' }, `${targets[0] ?? '/workspaces'}/${name}`),
                button('Open in editor', () => vs.post({ type: 'openProject', name }), {
                  secondary: true,
                  icon: 'remote',
                  disabled: !!busy,
                }),
              ),
            ),
          )
        : h('p', { class: 'hint' }, 'No projects yet.'),
      h(
        'p',
        { class: 'hint' },
        h('span', { class: 'mono' }, c.folders[0] ?? ''),
        ' on your machine is the sandbox’s projects folder.',
      ),
      h(
        'div',
        { class: 'actions' },
        button('New project…', act('newProject'), { icon: 'add', disabled: !!busy }),
        button('Add existing project…', act('addProject'), { secondary: true, icon: 'folder-opened' }),
      ),
    ),
    card(
      'Forwarded ports',
      d.ports.length
        ? h(
            'ul',
            { class: 'list-plain' },
            d.ports.map((p) => h('li', null, icon('plug'), `${p.container} → 127.0.0.1:${p.host}`)),
          )
        : h(
            'p',
            { class: 'hint' },
            c.network === 'none'
              ? 'Network disabled.'
              : c.network === 'host'
                ? 'Host network: all ports are shared with your machine.'
                : 'No forwarded ports.',
          ),
    ),
    h(
      'div',
      { class: 'actions' },
      button('Copy docker command', act('copyCommand'), { secondary: true, icon: 'clippy' }),
      button('Delete…', act('delete'), { secondary: true, icon: 'trash' }),
    ),
  );
}

function meter(label: string, value: string, pct: number, sub: string) {
  const p = Math.max(0, Math.min(100, pct));
  return card(
    null,
    h('div', { class: 'meter' }, h('strong', null, label)),
    h('div', { class: 'big-num' }, value),
    h(
      'div',
      {
        class: 'meter-track',
        role: 'meter',
        'aria-label': label,
        'aria-valuemin': '0',
        'aria-valuemax': '100',
        'aria-valuenow': String(Math.round(p)),
      },
      h('div', { class: 'meter-fill', dataset: { pct: String(p) } }),
    ),
    h('small', { class: 'hint' }, sub),
  );
}

function sparkline(values: number[], max: number) {
  const W = 300;
  const H = 48;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'spark');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'CPU usage over the last two minutes');
  const line = document.createElementNS(ns, 'polyline');
  const n = Math.max(values.length - 1, 1);
  line.setAttribute(
    'points',
    values.map((v, i) => `${(i / n) * W},${H - (Math.min(v, max) / (max || 1)) * (H - 2) - 1}`).join(' '),
  );
  svg.append(line);
  return svg;
}

function renderStats() {
  if (!statsEl || !data) return;
  const r = data.config.resources;
  const s = samples.at(-1);
  if (data.state !== 'running')
    return clear(
      statsEl,
      emptyState(
        'vm-outline',
        'Sandbox is not running',
        'Start it to see live CPU and memory usage.',
        button('Start', act('start'), { icon: 'debug-start' }),
      ),
    );
  if (!s)
    return clear(
      statsEl,
      h('p', { class: 'hint' }, h('vscode-progress-ring', { 'aria-label': 'Loading' }), ' Collecting stats…'),
    );
  const cpuOfLimit = s.cpuPercent / r.cpus;
  clear(
    statsEl,
    h(
      'div',
      { class: 'meters' },
      meter(
        'CPU',
        `${s.cpuPercent.toFixed(1)}%`,
        cpuOfLimit,
        `of ${r.cpus} CPU limit (${cpuOfLimit.toFixed(0)}% used)`,
      ),
      meter(
        'Memory',
        s.memUsage.split('/')[0].trim(),
        s.memPercent,
        `of ${r.memoryGb} GB limit (${s.memPercent.toFixed(0)}%)`,
      ),
      meter('Processes', String(s.pids), (s.pids / r.pids) * 100, `of ${r.pids} PIDs limit`),
    ),
    card(
      'CPU (last 2 min)',
      sparkline(
        samples.map((x) => x.cpuPercent),
        Math.max(100 * r.cpus, 1),
      ),
    ),
  );
  // Widths set via CSSOM (allowed by CSP, unlike inline style attributes).
  statsEl
    .querySelectorAll<HTMLElement>('.meter-fill')
    .forEach((el) => (el.style.width = `${el.dataset.pct}%`));
}

function tools(d: DashboardData) {
  const list = d.config.aiTools;
  return h(
    'div',
    null,
    card(
      'Installed AI tools',
      list.length
        ? h(
            'ul',
            { class: 'list-plain' },
            list.map((t) => {
              const entry = d.catalog.find((e) =>
                t.kind === 'cli' ? e.key === t.id : e.extensionId === t.id,
              );
              return h(
                'li',
                null,
                icon(t.kind === 'cli' ? 'terminal' : 'extensions'),
                h('strong', null, d.toolNames[t.id] ?? t.id),
                badge(t.kind === 'cli' ? 'CLI' : 'Extension'),
                entry && !availableIn(entry, d.registry) ? badge('not on this registry', 'warn') : null,
              );
            }),
          )
        : h('p', { class: 'hint' }, 'No AI tools selected.'),
      h(
        'p',
        { class: 'hint' },
        'Extensions install inside the sandbox when you open it in the editor. CLI agents are baked into the image — run them from the sandbox terminal.',
      ),
      h('div', { class: 'actions' }, button('Add or remove AI tools…', act('edit'), { icon: 'add' })),
    ),
  );
}

function logs() {
  logEl = h('pre', {
    class: 'log',
    tabindex: '0',
    role: 'log',
    'aria-label': 'Container logs',
  }) as HTMLPreElement;
  logEl.textContent = logLines.join('\n') || 'No output yet.';
  const followBox = h('vscode-checkbox', {
    checked: ui.follow,
    label: 'Follow',
    onchange: (e: Event) => {
      ui.follow = (e.target as HTMLInputElement).checked;
      vs.setState(ui);
      vs.post({ type: 'followLogs', follow: ui.follow });
    },
  });
  return h(
    'div',
    null,
    h(
      'div',
      { class: 'row' },
      followBox,
      button('Refresh', () => vs.post({ type: 'followLogs', follow: ui.follow }), {
        secondary: true,
        icon: 'refresh',
      }),
      button('Copy', () => vs.post({ type: 'copy', text: logLines.join('\n') }), {
        secondary: true,
        icon: 'copy',
      }),
    ),
    h(
      'p',
      { class: 'hint' },
      'Container output (the main process is "sleep infinity", so most activity happens in terminals).',
    ),
    logEl,
  );
}

function settings(d: DashboardData) {
  draft = structuredClone(d.config);
  const banner = h(
    'div',
    { class: 'banner', role: 'status', hidden: true },
    icon('warning'),
    h(
      'span',
      null,
      'Rebuild required to apply these changes. Your home volume (AI logins, history) is kept.',
    ),
    button('Rebuild now', () => draft && vs.post({ type: 'saveSettings', config: draft }), { icon: 'tools' }),
  );
  const dirty = () => (banner.hidden = JSON.stringify(draft) === JSON.stringify(d.config));
  const portsInput = h('input', {
    class: 'input',
    value: d.config.ports.join(', '),
    'aria-label': 'Forwarded ports (comma separated)',
    placeholder: '3000, 5173',
  }) as HTMLInputElement;
  const portsErr = h('div', { class: 'field-error', role: 'alert' });
  portsInput.addEventListener('input', () => {
    const ports = portsInput.value
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    const bad = ports.find((p) => !validPort(p));
    portsErr.textContent = bad !== undefined ? `Invalid port: ${bad}` : '';
    if (bad === undefined) draft!.ports = [...new Set(ports)].sort((a, b) => a - b);
    dirty();
  });
  const portsField = h(
    'div',
    { class: 'field', hidden: d.config.network === 'host' },
    h('label', null, 'Forwarded ports'),
    portsInput,
    portsErr,
  );
  const df = codeBlock(d.dockerfile, (t) => vs.post({ type: 'copy', text: t }), 'Dockerfile');
  const dockerBanner = h(
    'div',
    { class: 'banner', role: 'status', hidden: !d.config.dockerAccess },
    icon('warning'),
    DOCKER_ACCESS_BANNER,
  );
  return h(
    'div',
    null,
    banner,
    card(
      'Limits',
      sliderNumber({
        label: 'CPUs',
        min: 1,
        max: Math.max(1, d.host.cpus),
        step: 1,
        value: d.config.resources.cpus,
        onChange: (v) => {
          draft!.resources.cpus = v;
          dirty();
        },
      }),
      sliderNumber({
        label: 'Memory',
        unit: 'GB',
        min: 1,
        max: Math.max(1, d.host.memoryGb),
        step: 1,
        value: d.config.resources.memoryGb,
        onChange: (v) => {
          draft!.resources.memoryGb = v;
          dirty();
        },
      }),
      sliderNumber({
        label: 'Process limit (PIDs)',
        min: 64,
        max: 8192,
        step: 64,
        value: d.config.resources.pids,
        onChange: (v) => {
          draft!.resources.pids = v;
          dirty();
        },
      }),
    ),
    card(
      'Network',
      radioCards(
        'Network',
        [
          { value: 'full', title: 'Full', description: 'Internet access', icon: 'globe' },
          { value: 'none', title: 'None', description: 'Offline (--network none)', icon: 'circle-slash' },
          {
            value: 'host',
            title: 'Host network',
            description: 'Shares your machine’s network (less isolated)',
            icon: 'broadcast',
          },
        ],
        d.config.network,
        (v) => {
          draft!.network = v;
          portsField.hidden = v === 'host';
          dirty();
        },
      ),
      portsField,
    ),
    card(
      'Docker access',
      radioCards(
        'Docker access',
        [
          {
            value: 'off',
            title: 'Off',
            description: 'No access to the host Docker (recommended).',
            icon: 'shield',
          },
          { value: 'on', title: 'On — dangerous', description: 'Mounts the Docker socket.', icon: 'warning' },
        ],
        d.config.dockerAccess ? 'on' : 'off',
        (v) => {
          draft!.dockerAccess = v === 'on';
          dockerBanner.hidden = !draft!.dockerAccess;
          dirty();
        },
      ),
      dockerBanner,
    ),
    card(
      'More',
      h('p', { class: 'hint' }, 'Change folders, toolchains, AI tools and packages in the full editor.'),
      h(
        'div',
        { class: 'actions' },
        button('Edit all settings…', act('edit'), { secondary: true, icon: 'edit' }),
      ),
    ),
    h(
      'vscode-collapsible',
      { heading: 'Generated Dockerfile' },
      h('div', { class: 'collapsible-body' }, df.el),
    ),
  );
}

function renderTabs() {
  if (!data) return;
  const d = data;
  const tabs = h('vscode-tabs', {
    'selected-index': String(TABS.findIndex((t) => t.id === ui.tab)),
    'aria-label': 'Dashboard sections',
  });
  for (const t of TABS) {
    tabs.append(h('vscode-tab-header', { slot: 'header' }, t.label));
    const p = h('vscode-tab-panel');
    panels[t.id] = p;
    tabs.append(p);
  }
  tabs.addEventListener('vsc-tabs-select', (e: Event) => {
    const i = (e as CustomEvent<{ selectedIndex: number }>).detail.selectedIndex;
    ui.tab = TABS[i].id;
    vs.setState(ui);
    fillPanel(d);
    vs.post({ type: 'tab', tab: ui.tab });
  });
  clear(tabsHost, tabs);
  fillPanel(d);
}

function fillPanel(d: DashboardData) {
  const p = panels[ui.tab];
  if (!p) return;
  if (ui.tab === 'overview') clear(p, overview(d));
  if (ui.tab === 'resources') {
    statsEl = h('div', { 'aria-live': 'off' });
    clear(p, statsEl);
    renderStats();
  }
  if (ui.tab === 'tools') clear(p, tools(d));
  if (ui.tab === 'logs') clear(p, logs());
  if (ui.tab === 'settings') clear(p, settings(d));
}

vs.on('data', (m) => {
  const first = !data;
  const prevState = data?.state;
  data = m.data;
  renderHeader();
  // Don't wipe an in-progress settings draft on background refreshes.
  if (first) {
    renderTabs();
    vs.post({ type: 'tab', tab: ui.tab });
    if (ui.tab === 'logs' && ui.follow) vs.post({ type: 'followLogs', follow: true });
  } else if (ui.tab !== 'settings' && ui.tab !== 'logs') fillPanel(data);
  if (prevState && prevState !== data.state) live.textContent = `Sandbox is now ${data.state}`;
});
vs.on('stats', (m) => {
  if (m.stats) {
    samples.push(m.stats);
    if (samples.length > 60) samples.shift();
  }
  renderStats();
});
vs.on('logs', (m) => {
  if (m.reset) logLines.length = 0;
  logLines.push(...m.lines);
  if (logLines.length > 5000) logLines.splice(0, logLines.length - 5000);
  if (logEl) {
    const atBottom = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 40;
    logEl.textContent = logLines.join('\n') || 'No output yet.';
    if (atBottom) logEl.scrollTop = logEl.scrollHeight;
  }
});
vs.on('busy', (m) => {
  busy = m.busy ? m.label : undefined;
  renderHeader();
  live.textContent = busy ?? '';
});

vs.post({ type: 'ready' });
