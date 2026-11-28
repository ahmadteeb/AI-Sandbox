import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';

export interface PanelOptions {
  viewType: string;
  title: string;
  /** Bundle name under dist/webview (wizard | dashboard). */
  script: string;
  column?: vscode.ViewColumn;
  retainContextWhenHidden?: boolean;
}

export function nonce(): string {
  return randomBytes(16)
    .toString('base64')
    .replace(/[^A-Za-z0-9]/g, '');
}

/** Strict CSP: only our own bundled scripts/styles (nonce), registry icons over https. */
export function csp(cspSource: string, n: string): string {
  return [
    "default-src 'none'",
    `script-src 'nonce-${n}'`,
    `style-src ${cspSource} 'nonce-${n}'`,
    `font-src ${cspSource}`,
    `img-src ${cspSource} https: data:`,
  ].join('; ');
}

export function renderHtml(
  webview: vscode.Webview,
  extensionUri: vscode.Uri,
  script: string,
  title: string,
): string {
  const n = nonce();
  const asset = (f: string) =>
    webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'dist', 'webview', f)).toString();
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp(webview.cspSource, n)}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${asset('codicon.css')}" id="vscode-codicon-stylesheet" nonce="${n}">
<link rel="stylesheet" href="${asset('styles.css')}" nonce="${n}">
<title>${title}</title>
</head>
<body>
<div id="app" role="application" aria-label="${title}"></div>
<script type="module" nonce="${n}" src="${asset(`${script}.js`)}"></script>
</body>
</html>`;
}

/** A webview panel with typed messaging. */
export class Panel<In, Out> implements vscode.Disposable {
  readonly panel: vscode.WebviewPanel;
  private readonly subs: vscode.Disposable[] = [];

  constructor(
    context: vscode.ExtensionContext,
    o: PanelOptions,
    onMessage: (m: Out) => void | Promise<void>,
  ) {
    this.panel = vscode.window.createWebviewPanel(o.viewType, o.title, o.column ?? vscode.ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: o.retainContextWhenHidden ?? false,
      localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'dist', 'webview')],
    });
    this.panel.iconPath = vscode.Uri.joinPath(context.extensionUri, 'media', 'icon.png');
    this.panel.webview.html = renderHtml(this.panel.webview, context.extensionUri, o.script, o.title);
    this.subs.push(this.panel.webview.onDidReceiveMessage((m: Out) => onMessage(m)));
  }

  post(m: In): Thenable<boolean> {
    return this.panel.webview.postMessage(m);
  }

  onDidDispose(fn: () => void): void {
    this.subs.push(this.panel.onDidDispose(fn));
  }

  dispose(): void {
    this.subs.forEach((d) => d.dispose());
    this.panel.dispose();
  }
}
