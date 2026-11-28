import { button } from '../../shared/components';
import { h } from '../../shared/dom';
import type { StepModule } from '../context';

export const doneStep: StepModule = {
  id: 'done',
  title: 'Done',
  render(ctx) {
    const r = ctx.s.build?.result;
    const id = r && r.ok ? r.id : ctx.s.config.id;
    const act = (action: 'open' | 'terminal' | 'dashboard' | 'close') => () =>
      ctx.post({ type: 'done', action, id });
    return h(
      'div',
      { class: 'empty-state' },
      h('span', { class: 'codicon codicon-pass-filled big', 'aria-hidden': 'true' }),
      h('h1', { tabindex: '-1' }, `Sandbox “${ctx.s.config.name}” is ready`),
      h(
        'p',
        null,
        ctx.s.init.editor.openMode === 'devcontainers'
          ? 'Open it in a new window — AI extensions install inside the sandbox on first open. Sign in to your AI tools there; logins stay in the sandbox.'
          : 'Open it with code-server in your browser, or use the sandbox terminal for CLI agents.',
      ),
      h(
        'div',
        { class: 'actions' },
        button('Open in Editor', act('open'), { icon: 'remote' }),
        button('Open Terminal', act('terminal'), { secondary: true, icon: 'terminal' }),
        button('Open Dashboard', act('dashboard'), { secondary: true, icon: 'dashboard' }),
        button('Close', act('close'), { secondary: true }),
      ),
    );
  },
};
