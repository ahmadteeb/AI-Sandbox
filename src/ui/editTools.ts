import * as vscode from 'vscode';
import { availableIn, CATALOG, findEntry, refOf, requiredToolchains } from '../catalog/catalog';
import { TOOLCHAIN_INFO } from '../sandbox/toolchains';
import { validPort } from '../sandbox/validate';
import { TOOLCHAINS, type Sandbox, type SandboxConfig, type Toolchain } from '../sandbox/types';
import { rebuildWithProgress, type Services } from './commands';

const same = (a: string[], b: string[]) =>
  a.length === b.length && [...a].sort().join() === [...b].sort().join();

/** Rebuilding recreates the container and rebuilds the image, so always confirm. */
async function applyChange(s: Services, sb: Sandbox, config: SandboxConfig, what: string): Promise<void> {
  const ok = await vscode.window.showWarningMessage(
    `Apply ${what} to "${sb.config.name}"?`,
    {
      modal: true,
      detail:
        'The image is rebuilt (the first time can take a few minutes) and the container is recreated. Open editor windows attached to it will disconnect. Your projects, logins and home volume are kept.',
    },
    'Rebuild',
  );
  if (ok) await rebuildWithProgress(s.manager, sb, config);
}

export async function editToolchains(s: Services, sb: Sandbox): Promise<void> {
  const picks = await vscode.window.showQuickPick(
    TOOLCHAINS.map((t) => ({
      label: TOOLCHAIN_INFO[t].title,
      description: TOOLCHAIN_INFO[t].note,
      picked: sb.config.toolchains.includes(t),
      t,
    })),
    {
      canPickMany: true,
      title: `Toolchains in ${sb.config.name}`,
      placeHolder: 'Tick the toolchains to build into the image',
    },
  );
  if (!picks) return;
  // CLI agents need their runtime; keep it even if unticked.
  const required = requiredToolchains(sb.config.aiTools);
  const toolchains: Toolchain[] = [...new Set([...picks.map((p) => p.t), ...required])];
  const kept = required.filter((t) => !picks.some((p) => p.t === t));
  if (kept.length)
    void vscode.window.showInformationMessage(
      `${kept.map((t) => TOOLCHAIN_INFO[t].title).join(', ')} kept: an installed CLI agent needs it.`,
    );
  if (same(toolchains, sb.config.toolchains)) return void vscode.window.showInformationMessage('No changes.');
  await applyChange(s, sb, { ...sb.config, toolchains }, 'the new toolchains');
}

export async function editAiTools(s: Services, sb: Sandbox): Promise<void> {
  const registry = s.state.editor.registry;
  const selected = new Set(sb.config.aiTools.map((t) => t.id));
  const items = CATALOG.filter((e) => availableIn(e, registry) || selected.has(refOf(e).id)).map((e) => ({
    label: e.name,
    description: e.kind === 'cli' ? 'CLI agent' : 'Extension',
    detail: e.description,
    picked: selected.has(refOf(e).id),
    e,
  }));
  const picks = await vscode.window.showQuickPick(items, {
    canPickMany: true,
    matchOnDetail: true,
    title: `AI tools in ${sb.config.name}`,
    placeHolder: 'Tick the extensions and CLI agents to install inside the sandbox',
  });
  if (!picks) return;
  // Keep tools picked earlier from live registry search; they are not in the curated list.
  const custom = sb.config.aiTools.filter((t) => !findEntry(t));
  const aiTools = [...picks.map((p) => refOf(p.e)), ...custom];
  const needs = requiredToolchains(aiTools).filter((t) => !sb.config.toolchains.includes(t));
  if (
    same(
      aiTools.map((t) => t.id),
      sb.config.aiTools.map((t) => t.id),
    )
  )
    return void vscode.window.showInformationMessage('No changes.');
  await applyChange(
    s,
    sb,
    { ...sb.config, aiTools, toolchains: [...sb.config.toolchains, ...needs] },
    needs.length
      ? `the new AI tools (adds ${needs.map((t) => TOOLCHAIN_INFO[t].title).join(', ')})`
      : 'the new AI tools',
  );
}

/** Show the current ports as "3000, 5173"; add, change or remove entries, then rebuild. */
export async function editPorts(s: Services, sb: Sandbox): Promise<void> {
  if (sb.config.network !== 'full') {
    void vscode.window.showInformationMessage(
      sb.config.network === 'host'
        ? 'With the host network no ports need opening: everything in the sandbox is already on your machine’s ports.'
        : 'This sandbox has no network. Edit it and choose Full network to forward ports.',
    );
    return;
  }
  const parse = (v: string) =>
    v
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
  const text = await vscode.window.showInputBox({
    title: `Forwarded ports of ${sb.config.name}`,
    prompt: 'Container ports to publish on 127.0.0.1, separated by commas. Empty removes all.',
    value: sb.config.ports.join(', '),
    validateInput: (v) => {
      const bad = parse(v).find((p) => !validPort(p));
      return bad === undefined ? undefined : `Invalid port: ${Number.isNaN(bad) ? 'not a number' : bad}`;
    },
  });
  if (text === undefined) return;
  const ports = [...new Set(parse(text))].sort((a, b) => a - b);
  if (same(ports.map(String), sb.config.ports.map(String)))
    return void vscode.window.showInformationMessage('No changes.');
  await applyChange(
    s,
    sb,
    { ...sb.config, ports },
    ports.length ? `ports ${ports.join(', ')}` : 'no forwarded ports',
  );
}
