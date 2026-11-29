import * as os from 'node:os';
import * as vscode from 'vscode';
import { CATALOG } from '../../catalog/catalog';
import { searchRegistry } from '../../catalog/registry';
import { Cancelled } from '../../docker/cli';
import { openInEditor, prepareEditor } from '../../editor/open';
import { proposalEnabled } from '../../editor/resolver';
import { configChanges } from '../../sandbox/diff';
import { newConfig, suggestName, type BuildStep } from '../../sandbox/manager';
import { validateFolder } from '../../sandbox/runArgs';
import type { SandboxConfig } from '../../sandbox/types';
import type {
  BuildSnapshot,
  HostToWizard,
  WizardInit as InitData,
  WizardToHost,
} from '../../webview/shared/protocol';
import type { Services } from '../commands';
import { confirmDockerAccess } from '../dockerAccess';
import { describeError, friendlyError } from '../errors';
import { defaultNetwork, defaultResources, defaultUbuntu } from '../settings';
import { openTerminal } from '../terminal';
import { DashboardPanel } from './dashboardPanel';
import { Panel } from './panel';

export interface WizardInit {
  folder?: string;
  edit?: SandboxConfig;
  duplicate?: SandboxConfig;
}

export class WizardPanel {
  private static current?: WizardPanel;
  private readonly panel: Panel<HostToWizard, WizardToHost>;
  private init!: InitData;
  private build?: {
    snapshot: BuildSnapshot;
    cts: vscode.CancellationTokenSource;
    started: Map<string, number>;
  };
  private logBuffer: string[] = [];
  private logTimer?: NodeJS.Timeout;

  static async show(s: Services, init: WizardInit = {}): Promise<void> {
    const cur = WizardPanel.current;
    if (cur) {
      cur.panel.panel.reveal();
      // Don't throw away a running build; otherwise start the requested flow.
      if (!cur.build || cur.build.snapshot.result) {
        cur.build = undefined;
        await cur.reset(init);
      }
      return;
    }
    WizardPanel.current = new WizardPanel(s);
    await WizardPanel.current.reset(init);
  }

  private constructor(private readonly s: Services) {
    // retainContextWhenHidden is not used: the host buffers build progress and replays it when the webview reloads.
    this.panel = new Panel(
      s.context,
      { viewType: 'aiSandbox.wizard', title: 'New AI Sandbox', script: 'wizard' },
      (m) => this.onMessage(m).catch(friendlyError),
    );
    this.panel.onDidDispose(() => {
      this.build?.cts.cancel();
      clearTimeout(this.logTimer);
      WizardPanel.current = undefined;
    });
  }

  private async reset(o: WizardInit): Promise<void> {
    const { manager, state } = this.s;
    const docker = state.docker.state === 'ready' ? state.docker : await state.refreshDocker();
    const existing = (await manager.list().catch(() => [])).map((x) => x.config.name);
    const ws = (vscode.workspace.workspaceFolders ?? [])
      .filter((f) => f.uri.scheme === 'file')
      .map((f) => f.uri.fsPath);
    let config: SandboxConfig;
    if (o.edit) config = structuredClone(o.edit);
    else if (o.duplicate) {
      const base = o.duplicate;
      config = {
        ...newConfig(),
        ...structuredClone(base),
        id: newConfig().id,
        createdAt: new Date().toISOString(),
        name: suggestName(`${base.name}-copy`, existing),
      };
    } else {
      config = newConfig({
        ubuntu: defaultUbuntu(),
        network: defaultNetwork(),
        resources: defaultResources(),
      });
      if (o.folder && !validateFolder(o.folder, os.homedir())) {
        config.folders = [o.folder];
        config.name = suggestName(o.folder, existing);
      }
    }
    const hostCpus = docker.state === 'ready' ? docker.cpus : os.cpus().length;
    const hostMem = docker.state === 'ready' ? docker.memoryBytes : os.totalmem();
    this.init = {
      docker,
      editor: {
        appName: state.editor.appName,
        registry: state.editor.registry,
        devContainers: state.editor.devContainers?.extensionId,
        builtIn: proposalEnabled.value,
      },
      host: { cpus: hostCpus, memoryGb: Math.max(1, Math.floor(hostMem / 1024 ** 3)) },
      config,
      existingNames: existing,
      workspaceFolders: ws,
      catalog: CATALOG,
      original: o.edit,
    };
    this.panel.panel.title = o.edit ? `Edit ${o.edit.name}` : 'New AI Sandbox';
    await this.panel.post({ type: 'init', init: this.init });
  }

  private async onMessage(m: WizardToHost): Promise<void> {
    const { manager, state } = this.s;
    switch (m.type) {
      case 'ready':
        if (this.init)
          await this.panel.post({ type: 'init', init: { ...this.init, build: this.build?.snapshot } });
        return;
      case 'checkDocker':
      case 'startDocker':
      case 'installDocker': {
        if (m.type !== 'checkDocker')
          await vscode.commands.executeCommand(
            m.type === 'startDocker' ? 'aiSandbox.startDocker' : 'aiSandbox.installDocker',
          );
        const docker = await state.refreshDocker();
        this.init.docker = docker;
        await this.panel.post({ type: 'docker', docker });
        return;
      }
      case 'pickFolders': {
        const uris = await vscode.window.showOpenDialog({
          canSelectFolders: true,
          canSelectFiles: false,
          canSelectMany: m.multi,
          openLabel: 'Use folder',
        });
        if (uris?.length) await this.postFolders(uris.map((u) => u.fsPath));
        return;
      }
      case 'validateFolders':
        await this.postFolders(m.folders);
        return;
      case 'preview':
        try {
          await this.panel.post({
            type: 'preview',
            dockerfile: manager.dockerfile(m.config),
            command: manager.createCommandPreview(m.config),
            changes: this.init.original ? configChanges(this.init.original, m.config) : undefined,
          });
        } catch (e) {
          await this.panel.post({ type: 'preview', dockerfile: `# ${(e as Error).message}`, command: '' });
        }
        return;
      case 'create':
        if (!(await confirmDockerAccess(m.config, this.init.original))) {
          await this.panel.post({
            type: 'buildResult',
            result: { ok: false, error: 'Cancelled: Docker access was not confirmed.' },
          });
          return;
        }
        await this.runBuild(m.config);
        return;
      case 'cancelBuild':
        this.build?.cts.cancel();
        return;
      case 'copy':
        await vscode.env.clipboard.writeText(m.text);
        vscode.window.setStatusBarMessage('$(check) Copied to clipboard', 2000);
        return;
      case 'openIssue': {
        const body = `**Error**\n\n\`\`\`\n${m.error}\n\`\`\`\n\n**Editor:** ${vscode.env.appName} ${vscode.version} · ${process.platform}/${process.arch}\n\n**Last log lines**\n\n\`\`\`\n${m.log.split('\n').slice(-40).join('\n')}\n\`\`\`\n`;
        const url = `https://github.com/ahmadteeb/ai-sandbox/issues/new?title=${encodeURIComponent(`Build failed: ${m.error.slice(0, 80)}`)}&body=${encodeURIComponent(body).slice(0, 6000)}`;
        await vscode.env.openExternal(vscode.Uri.parse(url, true));
        return;
      }
      case 'search': {
        const r = await searchRegistry(state.editor.registry, m.query);
        await this.panel.post({ type: 'search', query: m.query, ...r });
        return;
      }
      case 'done': {
        const sb = await manager.get(m.id);
        if (m.action === 'close' || !sb) return this.panel.dispose();
        if (m.action === 'open') await openInEditor(this.s, sb);
        if (m.action === 'terminal') await openTerminal(manager, sb);
        if (m.action === 'dashboard') await DashboardPanel.show(this.s, sb.config.id);
        return;
      }
    }
  }

  private async postFolders(folders: string[]): Promise<void> {
    const errors: Record<string, string> = {};
    for (const f of folders) {
      const e = validateFolder(f, os.homedir());
      if (e) errors[f] = e;
    }
    await this.panel.post({ type: 'folders', folders, errors });
  }

  private row(
    row: BuildStep | 'editor',
    status: 'running' | 'done' | 'error' | 'skipped',
    detail?: string,
  ): void {
    const b = this.build!;
    if (status === 'running') b.started.set(row, Date.now());
    const ms = status === 'running' ? undefined : Date.now() - (b.started.get(row) ?? Date.now());
    b.snapshot.rows[row] = { status, detail, ms };
    void this.panel.post({ type: 'buildRow', row, status, detail, ms });
  }

  private log(line: string): void {
    this.build?.snapshot.log.push(line);
    const log = this.build?.snapshot.log;
    if (log && log.length > 5000) log.splice(0, log.length - 5000);
    this.logBuffer.push(line);
    this.logTimer ??= setTimeout(() => {
      this.logTimer = undefined;
      const lines = this.logBuffer.splice(0);
      void this.panel.post({ type: 'buildLog', lines });
    }, 100);
  }

  private async runBuild(config: SandboxConfig): Promise<void> {
    if (this.build && !this.build.snapshot.result) return; // already running
    const cts = new vscode.CancellationTokenSource();
    this.build = { snapshot: { rows: {}, log: [] }, cts, started: new Map() };
    const { manager } = this.s;
    const progress = {
      onStep: (step: BuildStep, st: 'running' | 'done' | 'error' | 'skipped', d?: string) =>
        this.row(step, st, d),
      onLog: (l: string) => this.log(l),
    };
    let result: NonNullable<BuildSnapshot['result']>;
    try {
      const original = this.init.original;
      if (!original) manager.discardPending(config.id);
      const sb = original
        ? await manager.rebuild(original.id, config, progress, cts.token)
        : await manager.create(config, progress, cts.token);
      this.row('editor', 'running');
      try {
        const detail = await prepareEditor(this.s, sb, (l) => this.log(l));
        this.row('editor', detail.skipped ? 'skipped' : 'done', detail.message);
      } catch (e) {
        // The sandbox itself works; editor setup can be retried on open.
        this.row('editor', 'error', (e as Error).message);
      }
      result = { ok: true, id: sb.config.id };
      this.init.original = original ? config : undefined;
    } catch (e) {
      const cancelled = e instanceof Cancelled;
      if (cancelled) manager.discardPending(config.id);
      const msg = cancelled ? 'Build cancelled.' : (describeError(e)?.message ?? (e as Error).message);
      this.log(`ERROR: ${msg}`);
      result = { ok: false, error: msg };
    } finally {
      cts.dispose();
    }
    this.build.snapshot.result = result;
    clearTimeout(this.logTimer);
    this.logTimer = undefined;
    const lines = this.logBuffer.splice(0);
    if (lines.length) await this.panel.post({ type: 'buildLog', lines });
    await this.panel.post({ type: 'buildResult', result });
  }
}
