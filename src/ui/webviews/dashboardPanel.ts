import * as os from 'node:os';
import * as vscode from 'vscode';
import { CATALOG, findEntry } from '../../catalog/catalog';
import { openInEditor } from '../../editor/open';
import { proposalEnabled } from '../../editor/resolver';
import { listProjects } from '../../sandbox/projects';
import type { Sandbox, SandboxConfig } from '../../sandbox/types';
import type { DashboardToHost, HostToDashboard } from '../../webview/shared/protocol';
import type { Services } from '../commands';
import { rebuildWithProgress } from '../commands';
import { confirmDockerAccess } from '../dockerAccess';
import { friendlyError } from '../errors';
import { openTerminal } from '../terminal';
import { Panel } from './panel';
import { WizardPanel } from './wizardPanel';

export class DashboardPanel {
  private static readonly panels = new Map<string, DashboardPanel>();
  private readonly panel: Panel<HostToDashboard, DashboardToHost>;
  private tab: string = 'overview';
  private statsTimer?: NodeJS.Timeout;
  private logsCts?: vscode.CancellationTokenSource;
  private readonly subs: vscode.Disposable[] = [];

  static async show(s: Services, idOrName: string): Promise<void> {
    const sb = await s.manager.get(idOrName);
    if (!sb) {
      vscode.window.showWarningMessage(`Sandbox "${idOrName}" was not found.`);
      return;
    }
    const existing = DashboardPanel.panels.get(sb.config.id);
    if (existing) return existing.panel.panel.reveal();
    DashboardPanel.panels.set(sb.config.id, new DashboardPanel(s, sb.config.id, sb.config.name));
  }

  private constructor(
    private readonly s: Services,
    private readonly id: string,
    name: string,
  ) {
    this.panel = new Panel(
      s.context,
      { viewType: 'aiSandbox.dashboard', title: `Sandbox: ${name}`, script: 'dashboard' },
      (m) => this.onMessage(m).catch(friendlyError),
    );
    this.subs.push(
      { dispose: s.manager.onDidChange(() => void this.sendData()).dispose },
      this.panel.panel.onDidChangeViewState(() => this.syncStats()),
    );
    this.panel.onDidDispose(() => {
      DashboardPanel.panels.delete(this.id);
      clearInterval(this.statsTimer);
      this.logsCts?.cancel();
      this.subs.forEach((d) => d.dispose());
    });
  }

  private async sandbox(): Promise<Sandbox | undefined> {
    return this.s.manager.get(this.id);
  }

  private async sendData(): Promise<void> {
    const sb = await this.sandbox().catch(() => undefined);
    if (!sb) {
      this.panel.dispose(); // deleted
      return;
    }
    this.panel.panel.title = `Sandbox: ${sb.config.name}`;
    const docker = this.s.state.docker;
    const toolNames = Object.fromEntries(sb.config.aiTools.map((t) => [t.id, findEntry(t)?.name ?? t.id]));
    await this.panel.post({
      type: 'data',
      data: {
        config: sb.config,
        state: sb.state,
        containerName: sb.containerName,
        image: sb.image,
        ports: sb.ports,
        error: sb.error,
        projects: listProjects(sb.config.folders[0] ?? ''),
        editorMode: proposalEnabled.value
          ? 'Built-in connection'
          : this.s.state.editor.devContainers
            ? `Dev Containers (${this.s.state.editor.devContainers.extensionId})`
            : 'Not enabled — run “AI Sandbox: Enable Built-in Editor Connection”',
        toolNames,
        catalog: CATALOG,
        registry: this.s.state.editor.registry,
        dockerfile: this.s.manager.dockerfile(sb.config),
        host: {
          cpus: docker.state === 'ready' ? docker.cpus : os.cpus().length,
          memoryGb: Math.floor((docker.state === 'ready' ? docker.memoryBytes : os.totalmem()) / 1024 ** 3),
        },
      },
    });
  }

  /** Poll `docker stats` every 2 s only while the Resources tab is visible. */
  private syncStats(): void {
    const want = this.tab === 'resources' && this.panel.panel.visible;
    if (want && !this.statsTimer) {
      const tick = async () => {
        const stats = await this.s.manager.stats(this.id).catch(() => undefined);
        await this.panel.post({ type: 'stats', stats: stats && { ...stats, at: Date.now() } });
      };
      void tick();
      this.statsTimer = setInterval(tick, 2000);
    } else if (!want && this.statsTimer) {
      clearInterval(this.statsTimer);
      this.statsTimer = undefined;
    }
  }

  private async loadLogs(follow: boolean): Promise<void> {
    this.logsCts?.cancel();
    const cts = new vscode.CancellationTokenSource();
    this.logsCts = cts;
    let buf: string[] = [];
    let first = true;
    const flush = () => {
      if (!buf.length && !first) return;
      void this.panel.post({ type: 'logs', lines: buf, reset: first });
      first = false;
      buf = [];
    };
    const timer = setInterval(flush, 200);
    try {
      await this.s.manager.logs(this.id, (l) => buf.push(l), { follow, tail: 500 }, cts.token);
    } finally {
      clearInterval(timer);
      flush();
    }
  }

  private async onMessage(m: DashboardToHost): Promise<void> {
    const { manager } = this.s;
    switch (m.type) {
      case 'ready':
        await this.sendData();
        return;
      case 'tab':
        this.tab = m.tab;
        this.syncStats();
        if (m.tab === 'logs') void this.loadLogs(false);
        else this.logsCts?.cancel();
        return;
      case 'followLogs':
        void this.loadLogs(m.follow);
        return;
      case 'copy':
        await vscode.env.clipboard.writeText(m.text);
        vscode.window.setStatusBarMessage('$(check) Copied', 2000);
        return;
      case 'saveSettings':
        if (await confirmDockerAccess(m.config, (await this.sandbox())?.config)) await this.rebuild(m.config);
        return;
      case 'openProject': {
        const sb = await this.sandbox();
        if (sb) await openInEditor(this.s, sb, m.name);
        return;
      }
      case 'action':
        break;
    }
    const sb = await this.sandbox();
    if (!sb) return;
    const busy = (label: string, fn: () => Thenable<unknown>) =>
      (async () => {
        await this.panel.post({ type: 'busy', busy: true, label });
        try {
          await fn();
        } finally {
          await this.panel.post({ type: 'busy', busy: false });
          await this.sendData();
        }
      })();
    switch (m.action) {
      case 'open':
        return openInEditor(this.s, sb);
      case 'terminal':
        await openTerminal(manager, sb);
        return;
      case 'start':
        return busy('Starting…', () => manager.start(this.id));
      case 'stop':
        return busy('Stopping…', () => manager.stop(this.id));
      case 'restart':
        return busy('Restarting…', () => manager.restart(this.id));
      case 'rebuild':
        return this.rebuild(sb.config);
      case 'edit':
        return WizardPanel.show(this.s, { edit: sb.config });
      case 'delete':
        await vscode.commands.executeCommand('aiSandbox.delete', sb);
        return;
      case 'newProject':
      case 'addProject':
        await vscode.commands.executeCommand(`aiSandbox.${m.action}`, sb);
        await this.sendData();
        return;
      case 'copyCommand':
        await vscode.env.clipboard.writeText(manager.createCommandPreview(sb.config));
        vscode.window.setStatusBarMessage('$(check) docker command copied', 2000);
        return;
    }
  }

  private async rebuild(config: SandboxConfig): Promise<void> {
    const sb = await this.sandbox();
    if (!sb) return;
    await this.panel.post({ type: 'busy', busy: true, label: 'Rebuilding…' });
    try {
      await rebuildWithProgress(this.s.manager, sb, config);
    } finally {
      await this.panel.post({ type: 'busy', busy: false });
      await this.sendData();
    }
  }
}
