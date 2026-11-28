import { availableIn, CATEGORIES, filterCatalog, refOf, type CatalogEntry } from '../../../catalog/catalog';
import { badge, card, toggleCards } from '../../shared/components';
import { h, id } from '../../shared/dom';
import type { HostToWizard } from '../../shared/protocol';
import type { Ctx, StepModule } from '../context';
import { TOOLCHAIN_INFO } from './environment';

let gridEl: HTMLElement | undefined;
let moreEl: HTMLElement | undefined;
let chipsEl: HTMLElement | undefined;
let timer: number | undefined;
let lastResults: { query: string; items: CatalogEntry[]; source: string; error?: string } | undefined;

const regLabel = (r: string) => (r === 'marketplace' ? 'Marketplace' : 'Open VSX');

function toItems(ctx: Ctx, entries: CatalogEntry[]) {
  const registry = ctx.s.init.editor.registry;
  return entries.map((e) => {
    const ok = availableIn(e, registry);
    const needs = e.needs?.map((t) => TOOLCHAIN_INFO[t].title).join(', ');
    return {
      id: refOf(e).id,
      title: e.name,
      subtitle: e.kind === 'extension' ? (e.publisher ?? e.extensionId) : 'Runs in the sandbox terminal',
      description: e.description,
      icon: e.kind === 'cli' ? 'terminal' : 'extensions',
      iconUrl: e.iconUrl,
      disabled: !ok,
      disabledReason: ok
        ? undefined
        : `Not on ${regLabel(registry)} — not installable in ${ctx.s.init.editor.appName}`,
      badges: [
        badge(e.kind === 'extension' ? 'Extension' : 'CLI', 'info'),
        ok ? null : badge(`Not on ${regLabel(registry)}`, 'warn'),
        needs ? badge(`needs ${needs}`, 'muted') : null,
      ].filter(Boolean) as HTMLElement[],
    };
  });
}

function toggle(ctx: Ctx, entries: CatalogEntry[], toolId: string, on: boolean) {
  const c = ctx.s.config;
  const entry = entries.find((e) => refOf(e).id === toolId);
  if (!entry) return;
  const ref = refOf(entry);
  ctx.s.toolNames = { ...ctx.s.toolNames, [ref.id]: entry.name };
  c.aiTools = on
    ? [...c.aiTools.filter((t) => t.id !== ref.id), ref]
    : c.aiTools.filter((t) => t.id !== ref.id);
  if (on && entry.needs) {
    const added = entry.needs.filter((t) => !c.toolchains.includes(t));
    if (added.length) {
      c.toolchains.push(...added);
      const note = `${added.map((t) => TOOLCHAIN_INFO[t].title).join(', ')} added for ${entry.name}.`;
      ctx.s.notes = [...ctx.s.notes, note];
      announce(note);
    }
  }
  ctx.update();
}

let liveEl: HTMLElement | undefined;
function announce(text: string) {
  if (liveEl) liveEl.textContent = text;
}

function renderGrid(ctx: Ctx) {
  const selected = new Set(ctx.s.config.aiTools.map((t) => t.id));
  const list = filterCatalog(ctx.s.init.catalog, { query: ctx.s.toolQuery, category: ctx.s.toolCategory });
  gridEl?.replaceChildren(
    list.length
      ? toggleCards('AI tools', toItems(ctx, list), selected, (tid, on) =>
          toggle(ctx, ctx.s.init.catalog, tid, on),
        )
      : h('p', { class: 'hint' }, 'No curated tools match.'),
  );
  renderMore(ctx);
}

function renderMore(ctx: Ctx) {
  if (!moreEl) return;
  const q = ctx.s.toolQuery.trim();
  if (!q || ctx.s.toolCategory === 'cli') return moreEl.replaceChildren();
  const r = lastResults;
  const head = h('h2', { class: 'card-title' }, `More from ${regLabel(ctx.s.init.editor.registry)}`);
  if (!r || r.query !== q)
    return moreEl.replaceChildren(
      head,
      h('p', { class: 'hint' }, h('vscode-progress-ring', { 'aria-label': 'Searching' }), ' Searching…'),
    );
  if (r.error)
    return moreEl.replaceChildren(head, h('p', { class: 'hint' }, 'Search unavailable — ', r.error));
  const known = new Set(ctx.s.init.catalog.map((e) => e.extensionId?.toLowerCase()));
  const items = r.items.filter((e) => !known.has(e.extensionId?.toLowerCase()));
  const selected = new Set(ctx.s.config.aiTools.map((t) => t.id));
  moreEl.replaceChildren(
    head,
    items.length
      ? toggleCards('More extensions', toItems(ctx, items), selected, (tid, on) =>
          toggle(ctx, items, tid, on),
        )
      : h('p', { class: 'hint' }, 'No other matches.'),
  );
}

export function onSearchResults(ctx: Ctx, m: Extract<HostToWizard, { type: 'search' }>) {
  lastResults = m;
  renderMore(ctx);
}

export const aiToolsStep: StepModule = {
  id: 'tools',
  title: 'AI tools',
  render(ctx) {
    gridEl = h('div');
    moreEl = h('section', { class: 'card', 'aria-live': 'polite' });
    liveEl = h('div', { class: 'sr-only', 'aria-live': 'polite' });
    const sid = id('search');
    const search = h('input', {
      id: sid,
      class: 'input',
      type: 'search',
      value: ctx.s.toolQuery,
      placeholder: 'Search AI tools…',
      'aria-label': 'Search AI tools',
      oninput: () => {
        ctx.s.toolQuery = search.value;
        renderGrid(ctx);
        ctx.update();
        clearTimeout(timer);
        const q = search.value.trim();
        if (q) timer = window.setTimeout(() => ctx.post({ type: 'search', query: q }), 300);
      },
    }) as HTMLInputElement;
    chipsEl = h('div', { class: 'chips', role: 'group', 'aria-label': 'Categories' });
    const renderChips = () =>
      chipsEl!.replaceChildren(
        ...[{ id: undefined, label: 'All' }, ...CATEGORIES].map((cat) =>
          h(
            'button',
            {
              type: 'button',
              class: 'chip',
              'aria-pressed': String(ctx.s.toolCategory === cat.id),
              onclick: () => {
                ctx.s.toolCategory = cat.id;
                renderChips();
                renderGrid(ctx);
                ctx.update();
              },
            },
            cat.label,
          ),
        ),
      );
    renderChips();
    const el = h(
      'div',
      null,
      h('h1', { tabindex: '-1' }, 'AI tools'),
      h(
        'p',
        { class: 'lead' },
        `Pick the AI extensions and CLI agents to install inside the sandbox. Nothing is selected by default. Extensions come from ${regLabel(ctx.s.init.editor.registry)}.`,
      ),
      card(null, h('div', { class: 'field' }, h('label', { for: sid }, 'Search'), search), chipsEl, gridEl),
      moreEl,
      liveEl,
    );
    renderGrid(ctx);
    if (ctx.s.toolQuery.trim()) ctx.post({ type: 'search', query: ctx.s.toolQuery.trim() });
    return el;
  },
};
