import * as vscode from 'vscode';
import { Cancelled, CommandFailed, DaemonDown, DockerNotFound, PermissionDenied } from '../docker/cli';

export interface FriendlyError {
  message: string;
  actions: { title: string; command: string; args?: unknown[] }[];
}

/** Map any thrown error to a message plus actions that fix or explain it. */
export function describeError(e: unknown): FriendlyError | undefined {
  if (e instanceof Cancelled) return undefined;
  if (e instanceof DockerNotFound)
    return {
      message: 'Docker is not installed (or "aiSandbox.dockerPath" is wrong).',
      actions: [
        { title: 'Install Docker', command: 'aiSandbox.installDocker' },
        {
          title: 'Set Docker path',
          command: 'workbench.action.openSettings',
          args: ['aiSandbox.dockerPath'],
        },
      ],
    };
  if (e instanceof DaemonDown)
    return {
      message: 'The Docker daemon is not running.',
      actions: [
        { title: 'Start Docker', command: 'aiSandbox.startDocker' },
        { title: 'Check again', command: 'aiSandbox.checkDocker' },
      ],
    };
  if (e instanceof PermissionDenied)
    return {
      message:
        process.platform === 'linux'
          ? 'Your user cannot access Docker. Add it to the "docker" group (sudo usermod -aG docker $USER) and log in again.'
          : 'Permission denied while talking to Docker. Restart Docker Desktop.',
      actions: [{ title: 'Check again', command: 'aiSandbox.checkDocker' }],
    };
  const msg = e instanceof Error ? e.message : String(e);
  if (e instanceof CommandFailed) {
    const s = e.stderr.toLowerCase();
    if (s.includes('no space left'))
      return { message: 'Docker ran out of disk space. Free space with "docker system prune".', actions: [] };
    if (s.includes('port is already allocated') || s.includes('address already in use'))
      return {
        message: 'A forwarded port is already in use on your machine. Change the ports and rebuild.',
        actions: [{ title: 'Edit sandbox', command: 'aiSandbox.edit' }],
      };
    if (
      /temporary failure resolving|could not resolve|network is unreachable|tls handshake timeout|dial tcp/.test(
        s,
      )
    )
      return {
        message: `Network problem while talking to Docker or a package server: ${msg}`,
        actions: [{ title: 'Retry', command: 'aiSandbox.refresh' }],
      };
    if (s.includes('is already in use by container'))
      return {
        message: 'A container with this sandbox name already exists. Delete it or pick another name.',
        actions: [{ title: 'Refresh', command: 'aiSandbox.refresh' }],
      };
    if (s.includes('no such container'))
      return {
        message: 'The sandbox container no longer exists (it was removed outside AI Sandbox).',
        actions: [{ title: 'Refresh', command: 'aiSandbox.refresh' }],
      };
  }
  return { message: msg, actions: [{ title: 'Show logs', command: 'aiSandbox.showOutput' }] };
}

export async function friendlyError(e: unknown): Promise<void> {
  const f = describeError(e);
  if (!f) return;
  output().appendLine(`[error] ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
  if (e instanceof CommandFailed && e.stderr) output().appendLine(e.stderr);
  const pick = await vscode.window.showErrorMessage(
    `AI Sandbox: ${f.message}`,
    ...f.actions.map((a) => a.title),
  );
  const a = f.actions.find((x) => x.title === pick);
  if (a) await vscode.commands.executeCommand(a.command, ...(a.args ?? []));
}

let channel: vscode.OutputChannel | undefined;
export function output(): vscode.OutputChannel {
  return (channel ??= vscode.window.createOutputChannel('AI Sandbox'));
}
