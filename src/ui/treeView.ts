import * as vscode from 'vscode';
import { findEntry } from '../catalog/catalog';
import type { SandboxManager } from '../sandbox/manager';
import { listProjects } from '../sandbox/projects';
import { TOOLCHAIN_INFO } from '../sandbox/toolchains';
import { NETWORK_LABEL } from '../sandbox/validate';
import type { Sandbox, SandboxState } from '../sandbox/types';
import type { AppState } from './state';

export type Node =
  | { type: 'sandbox'; sandbox: Sandbox }
  | { type: 'group'; sandbox: Sandbox; group: 'projects' | 'toolchains' | 'ports' | 'tools' }
  | {
      type: 'leaf';
      label: string;
      description?: string;
      icon: string;
      tooltip?: string;
      command?: vscode.Command;
    };

const STATE_ICON: Record<SandboxState, vscode.ThemeIcon> = {
  running: new vscode.ThemeIcon('vm-running', new vscode.ThemeColor('charts.green')),
  stopped: new vscode.ThemeIcon('vm-outline'),
  building: new vscode.ThemeIcon('sync~spin'),
  starting: new vscode.ThemeIcon('sync~spin'),
  'not-built': new vscode.ThemeIcon('vm-outline'),
  error: new vscode.ThemeIcon('error', new vscode.ThemeColor('errorForeground')),
};

const basename = (p: string) =>
  p
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .pop() ?? p;

export function sandboxTooltip(s: Sandbox): vscode.MarkdownString {
  const c = s.config;
  const tools = c.aiTools.map((t) => findEntry(t)?.name ?? t.id).join(', ') || '—';
  const md = new vscode.MarkdownString(undefined, true);
  md.appendMarkdown(`**$(shield) ${c.name}** — ${s.state}\n\n`);
  md.appendMarkdown(`- **Projects folder:** ${c.folders.map((f) => `\`${f}\``).join(', ')}\n`);
  md.appendMarkdown(`- **Ubuntu:** ${c.ubuntu}\n`);
  md.appendMarkdown(`- **Toolchains:** ${c.toolchains.join(', ') || '—'}\n`);
  md.appendMarkdown(`- **AI tools:** ${tools}\n`);
  md.appendMarkdown(`- **Network:** ${NETWORK_LABEL[c.network]}\n`);
  if (c.dockerAccess) md.appendMarkdown('- **$(warning) Docker access:** host Docker is reachable\n');
  md.appendMarkdown(
    `- **Limits:** ${c.resources.cpus} CPU · ${c.resources.memoryGb} GB · ${c.resources.pids} PIDs\n`,
  );
  if (s.error) md.appendMarkdown(`\n$(error) ${s.error}\n`);
  return md;
}

export class SandboxTree implements vscode.TreeDataProvider<Node>, vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  private subs: vscode.Disposable[] = [];

  constructor(
    private readonly manager: SandboxManager,
    private readonly state: AppState,
  ) {
    this.subs.push(
      manager.onDidChange(() => this.refresh()),
      state.onDidChange(() => this.refresh()),
    );
  }

  refresh(): void {
    this.emitter.fire(undefined);
  }

  async getChildren(node?: Node): Promise<Node[]> {
    if (!node) {
      if (this.state.docker.state !== 'ready') {
        await vscode.commands.executeCommand('setContext', 'aiSandbox.hasSandboxes', false);
        return []; // viewsWelcome explains what's wrong
      }
      const list = await this.manager.list().catch(async (e) => {
        await this.state.refreshDocker();
        vscode.window.showErrorMessage(`AI Sandbox: could not list sandboxes — ${(e as Error).message}`);
        return [];
      });
      await vscode.commands.executeCommand('setContext', 'aiSandbox.hasSandboxes', list.length > 0);
      return list.map((sandbox) => ({ type: 'sandbox', sandbox }));
    }
    if (node.type === 'sandbox')
      return (['projects', 'toolchains', 'ports', 'tools'] as const)
        .filter((group) => !(group === 'ports' && node.sandbox.config.network === 'host'))
        .map((group) => ({
          type: 'group',
          sandbox: node.sandbox,
          group,
        }));
    if (node.type === 'group') return this.groupChildren(node.sandbox, node.group);
    return [];
  }

  private groupChildren(s: Sandbox, group: 'projects' | 'toolchains' | 'ports' | 'tools'): Node[] {
    if (group === 'toolchains') {
      if (!s.config.toolchains.length)
        return [
          {
            type: 'leaf',
            label: 'None — click to add',
            icon: 'add',
            command: {
              command: 'aiSandbox.editToolchains',
              title: 'Edit Toolchains',
              arguments: [s.config.id],
            },
          },
        ];
      return s.config.toolchains.map((t) => ({
        type: 'leaf',
        label: TOOLCHAIN_INFO[t].title,
        description: TOOLCHAIN_INFO[t].note,
        icon: TOOLCHAIN_INFO[t].icon,
      }));
    }
    if (group === 'projects') {
      const projects = listProjects(s.config.folders[0] ?? '');
      if (!projects.length)
        return [
          {
            type: 'leaf',
            label: 'No projects yet — create one',
            icon: 'add',
            command: { command: 'aiSandbox.newProject', title: 'New Project', arguments: [s.config.id] },
          },
        ];
      return projects.map((name) => ({
        type: 'leaf',
        label: name,
        icon: 'folder',
        tooltip: `Open ${name} in the editor`,
        command: { command: 'aiSandbox.openProject', title: 'Open', arguments: [s.config.id, name] },
      }));
    }
    if (group === 'ports') {
      if (s.config.network === 'host')
        return [{ type: 'leaf', label: 'Host network — all ports shared', icon: 'globe' }];
      if (s.config.network === 'none')
        return [{ type: 'leaf', label: 'Network disabled', icon: 'circle-slash' }];
      if (!s.ports.length)
        return [
          {
            type: 'leaf',
            label: 'No forwarded ports — click to add',
            icon: 'add',
            command: {
              command: 'aiSandbox.editPorts',
              title: 'Edit Forwarded Ports',
              arguments: [s.config.id],
            },
          },
        ];
      return s.ports.map((p) => ({
        type: 'leaf',
        label: `${p.container}`,
        description: `→ 127.0.0.1:${p.host}`,
        icon: 'plug',
        command: {
          command: 'vscode.open',
          title: 'Open',
          arguments: [vscode.Uri.parse(`http://127.0.0.1:${p.host}`)],
        },
      }));
    }
    if (!s.config.aiTools.length) return [{ type: 'leaf', label: 'No AI tools selected', icon: 'info' }];
    return s.config.aiTools.map((t) => ({
      type: 'leaf',
      label: findEntry(t)?.name ?? t.id,
      description: t.kind === 'cli' ? 'CLI' : 'Extension',
      icon: t.kind === 'cli' ? 'terminal' : 'extensions',
    }));
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if (node.type === 'sandbox') {
      const s = node.sandbox;
      const item = new vscode.TreeItem(s.config.name, vscode.TreeItemCollapsibleState.Collapsed);
      item.id = s.config.id;
      item.iconPath = STATE_ICON[s.state];
      item.description =
        s.state === 'running' ? `running · ${s.config.folders.map(basename).join(', ')}` : s.state;
      item.tooltip = sandboxTooltip(s);
      item.contextValue = `sandbox.${s.state}`;
      item.accessibilityInformation = { label: `Sandbox ${s.config.name}, ${s.state}` };
      return item;
    }
    if (node.type === 'group') {
      const labels = {
        projects: 'Projects',
        toolchains: 'Toolchains',
        ports: 'Forwarded ports',
        tools: 'AI tools',
      };
      const icons = { projects: 'folder-library', toolchains: 'tools', ports: 'plug', tools: 'sparkle' };
      const item = new vscode.TreeItem(labels[node.group], vscode.TreeItemCollapsibleState.Collapsed);
      item.id = `${node.sandbox.config.id}/${node.group}`;
      item.iconPath = new vscode.ThemeIcon(icons[node.group]);
      item.contextValue = `group.${node.group}`;
      return item;
    }
    const item = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.None);
    item.description = node.description;
    item.iconPath = new vscode.ThemeIcon(node.icon);
    item.tooltip = node.tooltip;
    item.command = node.command;
    return item;
  }

  dispose(): void {
    this.subs.forEach((d) => d.dispose());
    this.emitter.dispose();
  }
}
