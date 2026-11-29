# AI Sandbox — Architecture

AI Sandbox is a UI-kind VS Code extension (`extensionKind: ["ui"]`): it always runs on the host, talks to Docker
through the `docker` CLI, and connects editor windows *into* sandbox containers.

## Modules

```mermaid
flowchart TD
  ext[extension.ts<br/>activate / wiring] --> cmds[ui/commands.ts]
  ext --> tree[ui/treeView.ts]
  ext --> status[ui/statusBar.ts]
  ext --> state[ui/state.ts<br/>Docker status + editor info → context keys]
  cmds --> wizard[ui/webviews/wizardPanel.ts]
  cmds --> dash[ui/webviews/dashboardPanel.ts]
  cmds --> term[ui/terminal.ts]
  cmds --> open[editor/open.ts]
  wizard --> panel[ui/webviews/panel.ts<br/>CSP · nonce · typed messages]
  dash --> panel
  panel -. postMessage .- web[webview/wizard · webview/dashboard<br/>browser bundles]
  web --> proto[webview/shared/protocol.ts]
  wizard --> proto
  dash --> proto
  open --> dc[editor/devcontainers.ts]
  open --> edet[editor/detect.ts]
  state --> edet
  wizard --> reg[catalog/registry.ts<br/>Marketplace / Open VSX search]
  wizard --> cat[catalog/catalog.ts + catalog.json]
  cmds --> mgr[sandbox/manager.ts]
  tree --> mgr
  dash --> mgr
  dc --> mgr
  mgr --> dfile[sandbox/dockerfile.ts]
  mgr --> rargs[sandbox/runArgs.ts<br/>security defaults · assertSafe]
  mgr --> labels[sandbox/labels.ts]
  mgr --> cli[docker/cli.ts<br/>spawn docker · typed errors]
  state --> det[docker/detect.ts]
  det --> cli
```

Browser-safe code shared with the webviews (no Node imports): `sandbox/validate.ts`, `sandbox/types.ts`,
`catalog/catalog.ts`, `webview/shared/protocol.ts`.

## Data flow: creating a sandbox

```mermaid
sequenceDiagram
  participant W as Wizard webview
  participant H as WizardPanel (host)
  participant M as SandboxManager
  participant D as docker CLI
  W->>H: create(config)
  H->>M: create(config, progress, token)
  M->>M: validateConfig (name, folders, limits)
  M->>D: pull ubuntu:<version>
  M->>D: build -t ai-sandbox/<ver>-<hash> - (Dockerfile on stdin, no context)
  M->>D: volume create ai-sandbox-<name>-home
  M->>D: create … --cap-drop=ALL --security-opt=no-new-privileges … (assertSafe)
  M->>D: start ai-sandbox-<name>
  M-->>H: onStep / onLog
  H-->>W: buildRow / buildLog (buffered for replay)
  H->>H: prepareEditor (nameConfigs file)
  H-->>W: buildResult
```

Cancelling kills the running `docker` child process. A failed build leaves an in-memory `error` sandbox
(shown in the tree) that can be retried.

## Opening a sandbox

`editor/detect.ts` derives the editor kind from `vscode.env.appName`/`uriScheme`, the registry (Microsoft VS Code →
Marketplace, everything else → Open VSX), and the Dev Containers provider (known extension ids, or the
`remote-containers.attachToRunningContainer` command). `chooseOpenMode` combines that with `aiSandbox.openMode`:

- **Dev Containers**: write `<globalStorage>/<provider>/nameConfigs/ai-sandbox-<name>.json`
  (`workspaceFolder`, `remoteUser: dev`, `extensions`), then `vscode.openFolder` on
  `vscode-remote://attached-container+<hex({"containerName":"/ai-sandbox-<name>"})>/workspaces/<first>`. Shared
  mode opens `/home/dev/.ai-sandbox/<name>.code-workspace`. If the nameConfigs write fails, the extension ids are
  installed after attach through the remote server CLI.

### Built-in remote resolver (forks)

`editor/resolver.ts` registers a `resolvers` proposed-API authority resolver for `ai-sandbox+<name>` (needs the
extension id in `argv.json` `enable-proposed-api`). On resolve, `editor/remoteServer.ts` downloads the editor's
server (URL from `product.json` `serverDownloadUrlTemplate`, cached in globalStorage), copies it into
`/home/dev/.ai-sandbox/server/<commit>` (home volume, so it survives rebuilds), installs the selected extensions,
starts it as `dev` on the unix socket `/tmp/ai-sandbox.sock` with a token from `~/.ai-sandbox/server-token`, and
opens a local `127.0.0.1` TCP proxy whose connections are piped through `docker exec -i … node -e <bridge>` to that
socket. It returns `ResolvedAuthority('127.0.0.1', port, token)`. Works with `--network none` because no container
port is published.

## State and labels

Docker is the only persistent store. Every sandbox container has:

| Label | Value |
|---|---|
| `ai-sandbox` | `1` |
| `ai-sandbox.id` | sandbox UUID |
| `ai-sandbox.name` | sandbox name (`[a-z0-9-]`, 2–40) |
| `ai-sandbox.config` | base64 of the `SandboxConfig` JSON (`schemaVersion: 1`, migrated by `labels.migrate`) |

The home volume `ai-sandbox-<name>-home` carries `ai-sandbox`, `ai-sandbox.id` and `ai-sandbox.name`. Images
`ai-sandbox/<ubuntu>-<sha256(Dockerfile + uid/gid)[0:12]>` carry `ai-sandbox=1` and are shared between sandboxes
with identical build options.

`SandboxManager.list()` runs `docker ps -a --filter label=ai-sandbox=1` and `docker inspect`, then decodes the
config label. `docker events --filter label=ai-sandbox=1` (debounced 300 ms, restarted when the daemon returns)
drives `onDidChange`, which refreshes the tree view and open dashboards.

## Security invariants

`sandbox/runArgs.ts` is the only place that builds `docker create` arguments. `assertSafe` rejects any argument
list that contains `--privileged`, `docker.sock`, `--cap-add`, host namespaces, devices, unconfined
seccomp/AppArmor, `-v`, or a port not bound to `127.0.0.1`, and requires `--cap-drop=ALL` and
`no-new-privileges`. `validateFolder` rejects `/`, the home folder or its parents, credential folders and
runtime sockets. Unit tests and the real-Docker tests in `test/docker` check these invariants.

## Tests

| Command | What |
|---|---|
| `npm test` | vitest unit tests (fake `spawn`, fake `fetch`, `vscode` stub) |
| `npm run test:docker` | real Docker: create a sandbox, check UID, dropped capabilities, no socket, mounts |
| `npm run test:e2e` | extension-host smoke test with `@vscode/test-electron` (skips without a display) |
