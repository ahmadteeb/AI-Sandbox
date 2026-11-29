import * as vscode from 'vscode';
import type { SandboxConfig } from '../sandbox/types';

export const DOCKER_ACCESS_WARNING =
  'Anything inside the sandbox, including AI agents, can control your host Docker: start containers that mount your whole disk, read other containers and volumes, and stop or delete them. That is equivalent to full control of this machine.';

/** Ask before turning Docker access on (not when it was already on). Returns false to cancel. */
export async function confirmDockerAccess(config: SandboxConfig, previous?: SandboxConfig): Promise<boolean> {
  if (!config.dockerAccess || previous?.dockerAccess) return true;
  const yes = 'Enable Docker access';
  const pick = await vscode.window.showWarningMessage(
    `Give "${config.name}" access to your host Docker?`,
    {
      modal: true,
      detail: `${DOCKER_ACCESS_WARNING}\n\nOnly enable this for work you trust, and consider turning it off again afterwards.`,
    },
    yes,
  );
  return pick === yes;
}
