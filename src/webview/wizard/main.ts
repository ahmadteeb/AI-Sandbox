import '@vscode-elements/elements/dist/main.js';
import { bridge } from '../shared/bridge';
import { button, stepper } from '../shared/components';
import { clear, h } from '../shared/dom';
import type { HostToWizard, WizardToHost } from '../shared/protocol';
import type { Ctx, StepModule, WizardState } from './context';
import { aiToolsStep, onSearchResults } from './steps/aiTools';
import { buildStep, onBuildLog, onBuildResult, onBuildRow } from './steps/build';
import { doneStep } from './steps/done';
import { environmentStep } from './steps/environment';
import { onFolders, projectStep } from './steps/project';
import { onPreview, reviewStep } from './steps/review';
import { resourcesStep } from './steps/resources';
import { onDocker, welcomeStep } from './steps/welcome';

const STEPS: StepModule[] = [
  welcomeStep,
  projectStep,
  environmentStep,
  aiToolsStep,
  resourcesStep,
  reviewStep,
  buildStep,
  doneStep,
];
const BUILD = STEPS.indexOf(buildStep);

const vs = bridge<HostToWizard, WizardToHost, WizardState>();
const app = document.getElementById('app')!;
let s: WizardState | undefined = vs.getState();

const content = h('main', { class: 'content', id: 'content', tabindex: '-1' });
const nav = h('div');
const footer = h('div', { class: 'footer' });
app.append(h('div', { class: 'wizard' }, nav, content), footer);

const ctx: Ctx = {
  get s() {
    return s!;
  },
  post: vs.post,
  update: () => {
    vs.setState(s!);
    renderFooter();
  },
  rerender: () => render(false),
  goTo: (i: number) => {
    s!.step = i;
    s!.maxStep = Math.max(s!.maxStep, i);
    render(true);
  },
  next: () => {
    const err = STEPS[s!.step].invalid?.(ctx);
    if (!err) ctx.goTo(s!.step + 1);
  },
  get isEdit() {
    return !!s?.init.original;
  },
};

function canGoTo(i: number): boolean {
  if (!s) return false;
  if (s.step >= BUILD) return false; // build started: no going back through the stepper
  if (i >= BUILD) return false;
  // completed steps are clickable; forward only up to furthest reached and only if everything before is valid
  if (i > s.maxStep) return false;
  for (let j = 0; j < i; j++) if (STEPS[j].invalid?.(ctx)) return false;
  return true;
}

function render(focus: boolean): void {
  if (!s) return;
  vs.setState(s);
  const step = STEPS[s.step];
  clear(
    nav,
    stepper(STEPS, s.step, canGoTo, (i) => ctx.goTo(i)),
  );
  clear(content, step.render(ctx));
  step.onEnter?.(ctx);
  renderFooter();
  if (focus) {
    const h1 = content.querySelector('h1') as HTMLElement | null;
    (h1 ?? content).focus();
  }
}

function renderFooter(): void {
  if (!s) return;
  const i = s.step;
  const step = STEPS[i];
  clear(
    nav,
    stepper(STEPS, i, canGoTo, (j) => ctx.goTo(j)),
  );
  if (i >= BUILD) {
    footer.hidden = true;
    return;
  }
  footer.hidden = false;
  const err = step.invalid?.(ctx);
  const selected = s.config.aiTools.length;
  const isReview = step.id === 'review';
  const primaryLabel = isReview ? (ctx.isEdit ? 'Rebuild Sandbox' : 'Create Sandbox') : 'Next';
  const primary = button(primaryLabel, () => (isReview ? startBuild() : ctx.next()), {
    disabled: !!err,
    icon: isReview ? 'rocket' : undefined,
  });
  if (err) primary.setAttribute('title', err);
  clear(
    footer,
    h(
      'div',
      { class: 'footer-inner' },
      i > 0 ? button('Back', () => ctx.goTo(i - 1), { secondary: true }) : null,
      h('span', { class: 'spacer' }),
      h(
        'span',
        { class: 'hint', 'aria-live': 'polite' },
        err ? err : selected ? `${selected} AI tool${selected > 1 ? 's' : ''} selected` : '',
      ),
      primary,
    ),
  );
}

function startBuild(): void {
  s!.build = { rows: {}, log: [] };
  ctx.goTo(BUILD);
  vs.post({ type: 'create', config: s!.config });
}

vs.on('init', ({ init }) => {
  // Keep progress from a previous session of this panel unless the host starts a different sandbox flow.
  if (!s || s.init.config.id !== init.config.id) {
    s = {
      step: 0,
      maxStep: 0,
      config: init.config,
      folderErrors: {},
      nameTouched: !!init.original,
      toolQuery: '',
      notes: [],
      init,
    };
  } else s.init = { ...init, config: s.init.config };
  if (init.build) {
    s.build = init.build;
    s.step = init.build.result?.ok ? STEPS.indexOf(doneStep) : BUILD;
  } else if (s.step >= BUILD && !s.build?.result) {
    s.step = STEPS.indexOf(reviewStep); // build was lost (window reload) — let the user retry from review
  }
  render(false);
});
vs.on('docker', (m) => s && onDocker(ctx, m.docker));
vs.on('folders', (m) => s && onFolders(ctx, m.folders, m.errors));
vs.on('preview', (m) => s && onPreview(ctx, m));
vs.on('search', (m) => s && onSearchResults(ctx, m));
vs.on('buildRow', (m) => s && onBuildRow(ctx, m));
vs.on('buildLog', (m) => s && onBuildLog(ctx, m.lines));
vs.on('buildResult', (m) => {
  if (!s) return;
  onBuildResult(ctx, m.result);
  if (m.result.ok) ctx.goTo(STEPS.indexOf(doneStep));
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && s && s.step < BUILD) {
    e.preventDefault();
    if (STEPS[s.step].id === 'review') {
      if (!STEPS[s.step].invalid?.(ctx)) startBuild();
    } else ctx.next();
  }
});

vs.post({ type: 'ready' });
