import { suggestName, validateName } from '../../../sandbox/validate';
import { button, card, segmented } from '../../shared/components';
import { h, icon, id } from '../../shared/dom';
import type { Ctx, StepModule } from '../context';

let foldersEl: HTMLElement | undefined;
let nameInput: HTMLInputElement | undefined;
let nameErr: HTMLElement | undefined;

export function onFolders(ctx: Ctx, folders: string[], errors: Record<string, string>) {
  const c = ctx.s.config;
  c.folders = c.mode === 'per-project' ? folders.slice(0, 1) : [...new Set([...c.folders, ...folders])];
  ctx.s.folderErrors = { ...ctx.s.folderErrors, ...errors };
  for (const k of Object.keys(ctx.s.folderErrors)) if (!c.folders.includes(k)) delete ctx.s.folderErrors[k];
  if (!ctx.s.nameTouched && !ctx.isEdit && c.folders[0]) {
    c.name = suggestName(c.folders[0], ctx.s.init.existingNames);
    if (nameInput) nameInput.value = c.name;
  }
  renderFolders(ctx);
  renderNameError(ctx);
  ctx.update();
}

function renderFolders(ctx: Ctx) {
  const c = ctx.s.config;
  const shared = c.mode === 'shared';
  foldersEl?.replaceChildren(
    c.folders.length
      ? h(
          'ul',
          { class: 'list-plain', 'aria-label': 'Selected folders' },
          c.folders.map((f) =>
            h(
              'li',
              null,
              icon('folder'),
              h('span', { class: 'mono' }, f),
              ctx.s.folderErrors[f] ? h('span', { class: 'field-error' }, ctx.s.folderErrors[f]) : null,
              h(
                'button',
                {
                  type: 'button',
                  class: 'icon-btn',
                  'aria-label': `Remove ${f}`,
                  onclick: () => {
                    c.folders = c.folders.filter((x) => x !== f);
                    delete ctx.s.folderErrors[f];
                    renderFolders(ctx);
                    ctx.update();
                  },
                },
                icon('close'),
              ),
            ),
          ),
        )
      : h('p', { class: 'hint' }, 'No folder selected yet.'),
    h(
      'div',
      { class: 'actions' },
      button(
        shared ? 'Add folder…' : c.folders.length ? 'Change folder…' : 'Choose folder…',
        () => ctx.post({ type: 'pickFolders', multi: shared }),
        { icon: 'folder-opened' },
      ),
      ctx.s.init.workspaceFolders.length
        ? button(
            shared && ctx.s.init.workspaceFolders.length > 1
              ? 'Use all workspace folders'
              : 'Use current workspace folder',
            () =>
              ctx.post({
                type: 'validateFolders',
                folders: shared ? ctx.s.init.workspaceFolders : ctx.s.init.workspaceFolders.slice(0, 1),
              }),
            { secondary: true, icon: 'root-folder' },
          )
        : null,
    ),
  );
}

function nameError(ctx: Ctx) {
  const others = ctx.s.init.existingNames.filter((n) => n !== ctx.s.init.original?.name);
  return validateName(ctx.s.config.name, others);
}

function renderNameError(ctx: Ctx) {
  if (nameErr) nameErr.textContent = ctx.s.config.name ? (nameError(ctx) ?? '') : '';
}

export const projectStep: StepModule = {
  id: 'project',
  title: 'Project',
  render(ctx) {
    const c = ctx.s.config;
    foldersEl = h('div');
    const nid = id('name');
    const errId = id('nameerr');
    nameErr = h('div', { class: 'field-error', id: errId, role: 'alert' });
    nameInput = h('input', {
      id: nid,
      class: 'input',
      value: c.name,
      readonly: ctx.isEdit,
      'aria-describedby': errId,
      spellcheck: 'false',
      autocomplete: 'off',
      oninput: () => {
        ctx.s.nameTouched = true;
        c.name = nameInput!.value.trim();
        renderNameError(ctx);
        ctx.update();
      },
    }) as HTMLInputElement;
    const el = h(
      'div',
      null,
      h('h1', { tabindex: '-1' }, 'Project'),
      h(
        'p',
        { class: 'lead' },
        'Pick the folder(s) the sandbox may see. Nothing else from your machine is mounted.',
      ),
      card(
        'Sandbox layout',
        segmented(
          'Sandbox layout',
          [
            { value: 'per-project', title: 'One sandbox per project', icon: 'folder' },
            { value: 'shared', title: 'Shared workspace', icon: 'folder-library' },
          ],
          c.mode,
          (v) => {
            c.mode = v;
            if (v === 'per-project') c.folders = c.folders.slice(0, 1);
            ctx.update();
            ctx.rerender();
          },
        ),
        h(
          'p',
          { class: 'hint' },
          c.mode === 'shared'
            ? 'Several folders share one sandbox and open as a multi-root workspace.'
            : 'Recommended: each project gets its own isolated sandbox.',
        ),
      ),
      card('Folders', foldersEl),
      card(
        'Name',
        h(
          'div',
          { class: 'field' },
          h('label', { for: nid }, 'Sandbox name'),
          nameInput,
          h(
            'small',
            { class: 'hint' },
            ctx.isEdit
              ? 'The name of an existing sandbox cannot be changed.'
              : `Container: ai-sandbox-<name> · lowercase letters, digits and dashes`,
          ),
          nameErr,
        ),
      ),
    );
    renderFolders(ctx);
    renderNameError(ctx);
    return el;
  },
  invalid(ctx) {
    const c = ctx.s.config;
    if (!c.folders.length) return 'Choose a project folder.';
    const fe = Object.values(ctx.s.folderErrors)[0];
    if (fe) return fe;
    return nameError(ctx);
  },
};
