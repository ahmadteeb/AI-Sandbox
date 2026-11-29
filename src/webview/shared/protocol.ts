// Typed message protocol shared by extension host and webviews. Type-only imports keep it browser-safe.
import type { CatalogEntry, RegistryKind } from '../../catalog/catalog';
import type { DockerStatus } from '../../docker/detect';
import type { BuildStep } from '../../sandbox/manager';
import type { PortBinding, SandboxConfig, SandboxState } from '../../sandbox/types';

export type WizardStepId =
  'welcome' | 'project' | 'environment' | 'tools' | 'resources' | 'review' | 'build' | 'done';
export type BuildRowId = BuildStep | 'editor';
export type RowStatus = 'pending' | 'running' | 'done' | 'error' | 'skipped';

export interface EditorSummary {
  appName: string;
  registry: RegistryKind;
  devContainers?: string;
  /** Our own remote resolver is active (forks that allow the `resolvers` API). */
  builtIn: boolean;
}

export interface WizardInit {
  docker: DockerStatus;
  editor: EditorSummary;
  host: { cpus: number; memoryGb: number };
  config: SandboxConfig;
  existingNames: string[];
  workspaceFolders: string[];
  catalog: CatalogEntry[];
  /** Set when editing an existing sandbox. */
  original?: SandboxConfig;
  /** Replay of an in-progress or finished build after the webview was reloaded. */
  build?: BuildSnapshot;
}

export interface BuildSnapshot {
  rows: Partial<Record<BuildRowId, { status: RowStatus; detail?: string; ms?: number }>>;
  log: string[];
  result?: { ok: true; id: string } | { ok: false; error: string };
}

export type HostToWizard =
  | { type: 'init'; init: WizardInit }
  | { type: 'docker'; docker: DockerStatus }
  | { type: 'folders'; folders: string[]; errors: Record<string, string> }
  | { type: 'preview'; dockerfile: string; command: string; changes?: string[] }
  | { type: 'buildRow'; row: BuildRowId; status: RowStatus; detail?: string; ms?: number }
  | { type: 'buildLog'; lines: string[] }
  | { type: 'buildResult'; result: NonNullable<BuildSnapshot['result']> }
  | { type: 'search'; query: string; items: CatalogEntry[]; source: string; error?: string };

export type WizardToHost =
  | { type: 'ready' }
  | { type: 'checkDocker' }
  | { type: 'startDocker' }
  | { type: 'installDocker' }
  | { type: 'pickFolders'; multi: boolean }
  | { type: 'validateFolders'; folders: string[] }
  | { type: 'preview'; config: SandboxConfig }
  | { type: 'create'; config: SandboxConfig }
  | { type: 'cancelBuild' }
  | { type: 'copy'; text: string }
  | { type: 'openIssue'; log: string; error: string }
  | { type: 'search'; query: string }
  | { type: 'done'; action: 'open' | 'terminal' | 'dashboard' | 'close'; id: string };

export interface DashboardData {
  projects: string[];
  config: SandboxConfig;
  state: SandboxState;
  containerName: string;
  image?: string;
  ports: PortBinding[];
  error?: string;
  editorMode: string;
  toolNames: Record<string, string>;
  catalog: CatalogEntry[];
  registry: RegistryKind;
  dockerfile: string;
  host: { cpus: number; memoryGb: number };
}

export interface StatsSample {
  cpuPercent: number;
  memUsage: string;
  memPercent: number;
  pids: number;
  at: number;
}

export type HostToDashboard =
  | { type: 'data'; data: DashboardData }
  | { type: 'stats'; stats?: StatsSample }
  | { type: 'logs'; lines: string[]; reset?: boolean }
  | { type: 'busy'; busy: boolean; label?: string };

export type DashboardToHost =
  | { type: 'ready' }
  | {
      type: 'action';
      action:
        | 'open'
        | 'terminal'
        | 'start'
        | 'stop'
        | 'restart'
        | 'rebuild'
        | 'edit'
        | 'delete'
        | 'copyCommand'
        | 'newProject'
        | 'addProject';
    }
  | { type: 'openProject'; name: string }
  | { type: 'tab'; tab: 'overview' | 'resources' | 'tools' | 'logs' | 'settings' }
  | { type: 'followLogs'; follow: boolean }
  | { type: 'saveSettings'; config: SandboxConfig }
  | { type: 'copy'; text: string };
