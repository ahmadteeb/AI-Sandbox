import type { Category } from '../../catalog/catalog';
import type { SandboxConfig } from '../../sandbox/types';
import type { BuildSnapshot, WizardInit, WizardStepId, WizardToHost } from '../shared/protocol';

export interface WizardState {
  step: number;
  maxStep: number;
  config: SandboxConfig;
  folderErrors: Record<string, string>;
  nameTouched: boolean;
  toolQuery: string;
  toolCategory?: Category;
  notes: string[];
  /** Display names for picked tools (incl. live search results). */
  toolNames?: Record<string, string>;
  build?: BuildSnapshot;
  init: WizardInit;
}

export interface Ctx {
  s: WizardState;
  post(m: WizardToHost): void;
  /** Persist state and refresh footer/validation (no re-render). */
  update(): void;
  /** Re-render the current step. */
  rerender(): void;
  goTo(step: number): void;
  next(): void;
  isEdit: boolean;
}

export interface StepModule {
  id: WizardStepId;
  title: string;
  render(ctx: Ctx): HTMLElement;
  /** Error that blocks "Next", if any. */
  invalid?(ctx: Ctx): string | undefined;
  onEnter?(ctx: Ctx): void;
}
