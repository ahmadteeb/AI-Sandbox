import * as vscode from 'vscode';
import { DockerCli } from '../docker/cli';
import { detectDocker, type DockerStatus } from '../docker/detect';
import { detectEditor, type EditorInfo } from '../editor/detect';

/** Shared runtime state: Docker availability and the detected editor. Mirrors into `when`-clause context keys. */
export class AppState {
  docker: DockerStatus = { state: 'daemon-down', message: 'Checking Docker…' };
  editor!: EditorInfo;
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.emitter.event;

  constructor(readonly cli: DockerCli) {}

  async refreshDocker(): Promise<DockerStatus> {
    this.docker = await detectDocker(this.cli).catch((e: Error) => ({
      state: 'daemon-down' as const,
      message: e.message,
    }));
    await vscode.commands.executeCommand('setContext', 'aiSandbox.dockerState', this.docker.state);
    this.emitter.fire();
    return this.docker;
  }

  async refreshEditor(): Promise<EditorInfo> {
    this.editor = detectEditor({
      appName: vscode.env.appName,
      uriScheme: vscode.env.uriScheme,
      extensions: vscode.extensions.all.map((e) => e.id),
      commands: await vscode.commands.getCommands(true),
    });
    return this.editor;
  }

  dispose(): void {
    this.emitter.dispose();
  }
}
