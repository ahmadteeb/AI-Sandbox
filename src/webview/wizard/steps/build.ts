import { button, errorState, progressList } from '../../shared/components';
import { h } from '../../shared/dom';
import type { BuildRowId, BuildSnapshot, HostToWizard } from '../../shared/protocol';
import type { Ctx, StepModule } from '../context';

export const BUILD_ROWS: { id: BuildRowId; title: string }[] = [
  { id: 'pull', title: 'Pull base image' },
  { id: 'build', title: 'Build image' },
  { id: 'volume', title: 'Create volume' },
  { id: 'container', title: 'Create container' },
  { id: 'start', title: 'Start' },
  { id: 'editor', title: 'Install editor extensions' },
];
const MAX_LOG = 5000;

let listEl: HTMLElement | undefined;
let logEl: HTMLPreElement | undefined;
let resultEl: HTMLElement | undefined;
let cancelEl: HTMLElement | undefined;

const snap = (ctx: Ctx): BuildSnapshot => (ctx.s.build ??= { rows: {}, log: [] });

function renderRows(ctx: Ctx) {
  const b = snap(ctx);
  listEl?.replaceChildren(
    progressList(
      BUILD_ROWS.map((r) => ({
        id: r.id,
        title: r.title,
        status: b.rows[r.id]?.status ?? 'pending',
        detail: b.rows[r.id]?.detail,
        ms: b.rows[r.id]?.ms,
      })),
    ),
  );
}

function renderResult(ctx: Ctx) {
  const r = snap(ctx).result;
  if (cancelEl) cancelEl.hidden = !!r;
  if (!resultEl) return;
  if (!r || r.ok) return resultEl.replaceChildren();
  const log = () => snap(ctx).log.join('\n');
  resultEl.replaceChildren(
    errorState(
      r.error,
      button(
        'Retry',
        () => {
          ctx.s.build = { rows: {}, log: [] };
          ctx.rerender();
          ctx.post({ type: 'create', config: ctx.s.config });
        },
        { icon: 'debug-restart' },
      ),
      button('Copy log', () => ctx.post({ type: 'copy', text: log() }), { secondary: true, icon: 'copy' }),
      button('Open issue', () => ctx.post({ type: 'openIssue', log: log(), error: r.error }), {
        secondary: true,
        icon: 'github',
      }),
      button('Back to review', () => ctx.goTo(5), { secondary: true }),
    ),
  );
}

export function onBuildRow(ctx: Ctx, m: Extract<HostToWizard, { type: 'buildRow' }>) {
  snap(ctx).rows[m.row] = { status: m.status, detail: m.detail, ms: m.ms };
  renderRows(ctx);
  ctx.update();
}

export function onBuildLog(ctx: Ctx, lines: string[]) {
  const b = snap(ctx);
  b.log.push(...lines);
  if (b.log.length > MAX_LOG) b.log.splice(0, b.log.length - MAX_LOG);
  if (logEl) {
    const atBottom = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 40;
    logEl.textContent = b.log.join('\n');
    if (atBottom) logEl.scrollTop = logEl.scrollHeight;
  }
}

export function onBuildResult(ctx: Ctx, result: NonNullable<BuildSnapshot['result']>) {
  snap(ctx).result = result;
  renderResult(ctx);
  ctx.update();
}

export const buildStep: StepModule = {
  id: 'build',
  title: 'Build',
  render(ctx) {
    listEl = h('div', { 'aria-live': 'polite' });
    logEl = h('pre', {
      class: 'log',
      tabindex: '0',
      'aria-label': 'Build log',
      role: 'log',
    }) as HTMLPreElement;
    logEl.textContent = snap(ctx).log.join('\n');
    resultEl = h('div');
    cancelEl = button('Cancel', () => ctx.post({ type: 'cancelBuild' }), {
      secondary: true,
      icon: 'stop-circle',
    });
    const el = h(
      'div',
      null,
      h(
        'h1',
        { tabindex: '-1' },
        ctx.isEdit ? `Rebuilding ${ctx.s.config.name}` : `Building ${ctx.s.config.name}`,
      ),
      h(
        'p',
        { class: 'lead' },
        'The first build downloads packages and can take a few minutes. Later builds with the same options reuse the cached image.',
      ),
      resultEl,
      h('section', { class: 'card' }, listEl, h('div', { class: 'actions' }, cancelEl)),
      h(
        'vscode-collapsible',
        { heading: 'Live log', open: true },
        h('div', { class: 'collapsible-body' }, logEl),
      ),
    );
    renderRows(ctx);
    renderResult(ctx);
    queueMicrotask(() => logEl && (logEl.scrollTop = logEl.scrollHeight));
    return el;
  },
};
