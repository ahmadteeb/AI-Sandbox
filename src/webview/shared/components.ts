import { h, icon, id } from './dom';
import type { RowStatus } from './protocol';

export interface StepDef {
  id: string;
  title: string;
}

/** Left stepper: numbered steps, check marks for completed ones, clickable when allowed. */
export function stepper(
  steps: StepDef[],
  current: number,
  canGoTo: (i: number) => boolean,
  onGo: (i: number) => void,
) {
  return h(
    'nav',
    { class: 'stepper', 'aria-label': 'Wizard steps' },
    h(
      'ol',
      null,
      steps.map((s, i) => {
        const done = i < current;
        const clickable = i !== current && canGoTo(i);
        return h(
          'li',
          { class: `step ${i === current ? 'current' : ''} ${done ? 'done' : ''}` },
          h(
            'button',
            {
              type: 'button',
              class: 'step-btn',
              disabled: !clickable,
              'aria-current': i === current ? 'step' : undefined,
              'aria-label': `Step ${i + 1}: ${s.title}${done ? ' (completed)' : ''}`,
              onclick: () => clickable && onGo(i),
            },
            h('span', { class: 'step-num', 'aria-hidden': 'true' }, done ? icon('check') : String(i + 1)),
            h('span', { class: 'step-title' }, s.title),
          ),
        );
      }),
    ),
  );
}

export function card(title: string | null, ...body: (Node | string | false | undefined)[]) {
  return h('section', { class: 'card' }, title ? h('h2', { class: 'card-title' }, title) : null, ...body);
}

export function badge(
  text: string,
  kind: 'info' | 'ok' | 'warn' | 'error' | 'muted' = 'info',
  title?: string,
) {
  return h('span', { class: `badge badge-${kind}`, title }, text);
}

export interface RadioOption<T extends string> {
  value: T;
  title: string;
  description?: string;
  icon?: string;
  badge?: string;
}

/** Radio cards with roving tabindex + arrow keys (WAI-ARIA radio group). */
export function radioCards<T extends string>(
  label: string,
  options: RadioOption<T>[],
  value: T,
  onChange: (v: T) => void,
  cls = '',
) {
  const group = h('div', { class: `radio-cards ${cls}`, role: 'radiogroup', 'aria-label': label });
  const buttons: HTMLElement[] = [];
  const select = (i: number, focus: boolean) => {
    buttons.forEach((b, j) => {
      b.setAttribute('aria-checked', String(i === j));
      b.tabIndex = i === j ? 0 : -1;
      b.classList.toggle('selected', i === j);
    });
    if (focus) buttons[i].focus();
    onChange(options[i].value);
  };
  options.forEach((o, i) => {
    const b = h(
      'div',
      {
        class: `radio-card ${o.value === value ? 'selected' : ''}`,
        role: 'radio',
        'aria-checked': String(o.value === value),
        tabindex: o.value === value ? '0' : '-1',
        onclick: () => select(i, false),
        onkeydown: (e: KeyboardEvent) => {
          const n = options.length;
          if (e.key === 'ArrowDown' || e.key === 'ArrowRight') select((i + 1) % n, true);
          else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') select((i - 1 + n) % n, true);
          else if (e.key === ' ' || e.key === 'Enter') select(i, false);
          else return;
          e.preventDefault();
        },
      },
      h('span', { class: 'radio-dot', 'aria-hidden': 'true' }),
      o.icon ? icon(o.icon) : null,
      h(
        'span',
        { class: 'radio-text' },
        h('strong', null, o.title, o.badge ? [' ', badge(o.badge, 'ok')] : null),
        o.description ? h('small', null, o.description) : null,
      ),
    );
    buttons.push(b);
    group.append(b);
  });
  if (!options.some((o) => o.value === value) && buttons[0]) buttons[0].tabIndex = 0;
  return group;
}

/** Segmented control (two or three mutually exclusive options). */
export function segmented<T extends string>(
  label: string,
  options: { value: T; title: string; icon?: string }[],
  value: T,
  onChange: (v: T) => void,
) {
  return radioCards(label, options, value, onChange, 'segmented');
}

export interface ToggleItem {
  id: string;
  title: string;
  subtitle?: string;
  description?: string;
  icon?: string;
  iconUrl?: string;
  badges?: HTMLElement[];
  disabled?: boolean;
  disabledReason?: string;
}

/** Grid of checkable cards. */
export function toggleCards(
  label: string,
  items: ToggleItem[],
  selected: Set<string>,
  onToggle: (id: string, on: boolean) => void,
) {
  return h(
    'div',
    { class: 'toggle-grid', role: 'group', 'aria-label': label },
    items.map((it) => {
      const on = selected.has(it.id);
      const el = h(
        'div',
        {
          class: `toggle-card ${on ? 'selected' : ''} ${it.disabled ? 'disabled' : ''}`,
          role: 'checkbox',
          tabindex: '0',
          'aria-checked': String(on),
          'aria-disabled': it.disabled ? 'true' : undefined,
          title: it.disabled ? it.disabledReason : undefined,
          onclick: () => toggle(),
          onkeydown: (e: KeyboardEvent) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault();
              toggle();
            }
          },
        },
        h(
          'div',
          { class: 'toggle-head' },
          it.iconUrl
            ? h('img', { class: 'toggle-img', src: it.iconUrl, alt: '' })
            : icon(it.icon ?? 'package'),
          h(
            'div',
            { class: 'toggle-titles' },
            h('strong', null, it.title),
            it.subtitle ? h('small', null, it.subtitle) : null,
          ),
          h('span', {
            class: `check codicon codicon-${on ? 'pass-filled' : 'circle-large-outline'}`,
            'aria-hidden': 'true',
          }),
        ),
        it.description ? h('p', { class: 'toggle-desc' }, it.description) : null,
        it.badges?.length ? h('div', { class: 'badges' }, it.badges) : null,
      );
      function toggle() {
        if (it.disabled) return;
        const now = el.getAttribute('aria-checked') !== 'true'; // the DOM is the source of truth; `selected` is only the initial state
        el.classList.toggle('selected', now);
        el.setAttribute('aria-checked', String(now));
        el.querySelector('.check')!.className =
          `check codicon codicon-${now ? 'pass-filled' : 'circle-large-outline'}`;
        onToggle(it.id, now);
      }
      return el;
    }),
  );
}

/** Tag input: type + Enter/comma to add, Backspace/× to remove. */
export function tagInput(
  label: string,
  values: string[],
  validate: (v: string) => string | undefined,
  onChange: (v: string[]) => void,
  placeholder = '',
) {
  const tags = [...values];
  const inputId = id('tag');
  const errId = id('tagerr');
  const list = h('div', { class: 'tags', role: 'list' });
  const err = h('div', { class: 'field-error', id: errId, role: 'alert' });
  const input = h('input', {
    id: inputId,
    class: 'input',
    placeholder,
    'aria-describedby': errId,
    autocomplete: 'off',
  }) as HTMLInputElement;
  const render = () => {
    list.replaceChildren(
      ...tags.map((t, i) =>
        h(
          'span',
          { class: 'tag', role: 'listitem' },
          t,
          h(
            'button',
            { type: 'button', class: 'icon-btn', 'aria-label': `Remove ${t}`, onclick: () => remove(i) },
            icon('close'),
          ),
        ),
      ),
    );
  };
  const remove = (i: number) => {
    tags.splice(i, 1);
    render();
    onChange([...tags]);
    input.focus();
  };
  const add = () => {
    const parts = input.value
      .split(/[\s,]+/)
      .map((x) => x.trim())
      .filter(Boolean);
    for (const v of parts) {
      const e = validate(v);
      if (e) return (err.textContent = e);
      if (!tags.includes(v)) tags.push(v);
    }
    err.textContent = '';
    input.value = '';
    render();
    onChange([...tags]);
    return undefined;
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add();
    } else if (e.key === 'Backspace' && !input.value && tags.length) remove(tags.length - 1);
  });
  input.addEventListener('blur', () => input.value && add());
  render();
  return h(
    'div',
    { class: 'field' },
    h('label', { for: inputId }, label),
    h('div', { class: 'tag-input' }, list, input),
    err,
  );
}

/** Range slider bound to a number input. */
export function sliderNumber(o: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  unit?: string;
  onChange: (v: number) => void;
}) {
  const rid = id('range');
  const nid = id('num');
  const range = h('input', {
    type: 'range',
    id: rid,
    min: o.min,
    max: o.max,
    step: o.step,
    value: o.value,
    'aria-label': o.label,
  }) as HTMLInputElement;
  const num = h('input', {
    type: 'number',
    id: nid,
    class: 'input num',
    min: o.min,
    max: o.max,
    step: o.step,
    value: o.value,
    'aria-label': `${o.label} value`,
  }) as HTMLInputElement;
  const set = (v: number, from: HTMLInputElement) => {
    if (Number.isNaN(v)) return;
    const clamped = Math.min(o.max, Math.max(o.min, v));
    if (from !== range) range.value = String(clamped);
    if (from !== num) num.value = String(clamped);
    o.onChange(clamped);
  };
  range.addEventListener('input', () => set(range.valueAsNumber, range));
  num.addEventListener('change', () => {
    set(num.valueAsNumber, num);
    num.value = range.value;
  });
  return h(
    'div',
    { class: 'field slider' },
    h('label', { for: rid }, o.label),
    h('div', { class: 'slider-row' }, range, num, o.unit ? h('span', { class: 'unit' }, o.unit) : null),
    h('small', { class: 'hint' }, `${o.min}–${o.max}${o.unit ? ' ' + o.unit : ''}`),
  );
}

/** Monospace code block with a copy button. */
export function codeBlock(text: string, onCopy: (t: string) => void, label = 'Code') {
  const pre = h('pre', { class: 'code', tabindex: '0', 'aria-label': label }, text);
  const btn = h(
    'vscode-button',
    {
      secondary: true,
      icon: 'copy',
      'aria-label': `Copy ${label}`,
      onclick: () => {
        onCopy(pre.textContent ?? '');
        btn.setAttribute('icon', 'check');
        setTimeout(() => btn.setAttribute('icon', 'copy'), 1500);
      },
    },
    'Copy',
  );
  return { el: h('div', { class: 'code-wrap' }, btn, pre), set: (t: string) => (pre.textContent = t) };
}

const ROW_ICON: Record<RowStatus, string> = {
  pending: 'circle-large-outline',
  running: 'loading',
  done: 'pass-filled',
  error: 'error',
  skipped: 'circle-slash',
};

export function statusIcon(s: RowStatus) {
  return h('span', {
    class: `codicon codicon-${ROW_ICON[s]} ${s === 'running' ? 'codicon-modifier-spin' : ''} status-${s}`,
    'aria-hidden': 'true',
  });
}

/** Vertical progress list: one row per step with status icon and duration. */
export function progressList(
  rows: { id: string; title: string; status: RowStatus; detail?: string; ms?: number }[],
) {
  return h(
    'ol',
    { class: 'progress-list', 'aria-label': 'Build progress' },
    rows.map((r) =>
      h(
        'li',
        { class: `progress-row status-${r.status}`, 'aria-label': `${r.title}: ${r.status}` },
        statusIcon(r.status),
        h(
          'span',
          { class: 'progress-title' },
          r.title,
          r.detail ? h('small', { class: 'progress-detail' }, r.detail) : null,
        ),
        h('span', { class: 'progress-ms' }, r.ms !== undefined ? formatMs(r.ms) : ''),
      ),
    ),
  );
}

export function formatMs(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const s = Math.round(ms / 100) / 10;
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
}

export function emptyState(iconName: string, title: string, text: string, ...actions: HTMLElement[]) {
  return h(
    'div',
    { class: 'empty-state' },
    h('span', { class: `codicon codicon-${iconName} big`, 'aria-hidden': 'true' }),
    h('h3', null, title),
    h('p', null, text),
    h('div', { class: 'actions' }, actions),
  );
}

export function errorState(message: string, ...actions: HTMLElement[]) {
  return h(
    'div',
    { class: 'error-state', role: 'alert' },
    icon('error'),
    h('div', null, h('p', null, message), h('div', { class: 'actions' }, actions)),
  );
}

export function button(
  label: string,
  onClick: () => void,
  o: { secondary?: boolean; icon?: string; disabled?: boolean; id?: string } = {},
) {
  return h(
    'vscode-button',
    {
      secondary: o.secondary,
      icon: o.icon,
      disabled: o.disabled,
      id: o.id,
      onclick: (e: Event) => {
        if ((e.currentTarget as HTMLElement).hasAttribute('disabled')) return;
        onClick();
      },
    },
    label,
  );
}

export function field(
  label: string,
  control: HTMLElement,
  opts: { error?: string; hint?: string; errId?: string } = {},
) {
  const cid = control.id || id('f');
  control.id = cid;
  const errId = opts.errId ?? id('err');
  control.setAttribute('aria-describedby', errId);
  return h(
    'div',
    { class: 'field' },
    h('label', { for: cid }, label),
    control,
    opts.hint ? h('small', { class: 'hint' }, opts.hint) : null,
    h('div', { class: 'field-error', id: errId, role: 'alert' }, opts.error ?? ''),
  );
}

export function checkList(
  items: { ok: boolean | 'pending' | 'warn'; label: string; detail?: string }[],
  label = 'Checks',
) {
  return h(
    'ul',
    { class: 'check-list', 'aria-label': label },
    items.map((i) =>
      h(
        'li',
        null,
        statusIcon(i.ok === 'pending' ? 'running' : i.ok === 'warn' ? 'skipped' : i.ok ? 'done' : 'error'),
        h('span', null, h('strong', null, i.label), i.detail ? h('small', null, ' — ', i.detail) : null),
      ),
    ),
  );
}
