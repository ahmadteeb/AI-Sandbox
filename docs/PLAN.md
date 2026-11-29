# AI Sandbox — Product Spec & Autonomous Build Plan

> This file is the single source of truth for building the **AI Sandbox** VS Code extension.
> Claude Code: work through the phases **in order**, tick each checkbox when done, commit after every phase,
> and never stop to ask questions — when something is ambiguous, choose the option that best fits this spec,
> record it in `docs/DECISIONS.md`, and keep going.

---

## 1. Product summary

**AI Sandbox** (publisher `ahmadteeb`, extension id `ahmadteeb.ai-sandbox`) creates isolated Docker
(Ubuntu) environments for AI-assisted development. The user's project is bind-mounted from the host, and the
editor connects *into* the container so that AI extensions and AI CLIs (Claude Code, Codex, Copilot, Gemini,
Cline, …) run **inside the sandbox**, not on the host. The goal is to remove the risk of an AI agent touching
the rest of the user's system.

### Agreed decisions (do not change)

| Area | Decision |
|---|---|
| Editors | VS Code **and** forks (Cursor, Antigravity, VSCodium, Windsurf…). Auto-detect a Dev Containers–compatible extension; if absent, fall back to **code-server inside the container** + CLI agents in the sandbox terminal |
| Host OS | Linux, macOS, Windows (Docker Desktop). No WSL-specific setup. Linux: map host UID/GID |
| Sandbox ↔ project | **User chooses**: one sandbox per project (default) or a shared workspace with several folders |
| Network | Two modes in v1: **Full** (default) and **None** (`--network none`). Allowlist proxy is out of scope |
| AI tools | Curated catalog (~20 entries) **+ live search** of the extension registry. **Nothing preinstalled / nothing pre-checked** |
| Registry | Microsoft VS Code → Visual Studio Marketplace. Forks → **Open VSX**. Show only installable items; mark unavailable ones |
| Image | **Generated Dockerfile**: Ubuntu base + selected toolchains, built locally, tag = hash of options |
| Project protection | None (user manages it) |
| AI logins | **Named volume per sandbox** mounted at the user's home config dirs; never shared with host |
| Commands | Integrated terminal (`docker exec -it`) |
| Distribution | VS Code Marketplace **and** Open VSX |

### Security defaults (always on, not configurable off in v1)
- Non-root user `dev` (UID/GID mapped to host on Linux, 1000 elsewhere), passwordless sudo **off**.
- `--cap-drop=ALL`, `--security-opt=no-new-privileges`, never `--privileged`.
- **Never** mount the Docker socket (except the owner-enabled, per-sandbox, off-by-default "Docker access" opt-in), `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config`, `~/.gitconfig`, or the host home.
- Only the chosen project folder(s) are bind-mounted (`/workspaces/<folder-name>`).
- Resource limits: `--cpus` (default 2), `--memory` (default 4g), `--pids-limit` (default 512).
- Published ports bind to `127.0.0.1` only.
- code-server (fallback mode) binds to `127.0.0.1` with a random password/token stored in VS Code SecretStorage.

---

## 2. Tech stack & conventions

- **TypeScript** (strict), Node 20+, VS Code engine `^1.90.0`.
- Bundler: **esbuild** (two bundles: `dist/extension.js` (node/cjs) and `dist/webview/*.js` (browser/esm)).
- Docker access: **spawn the `docker` CLI** (respects contexts, Docker Desktop, Colima, OrbStack). No dockerode.
- Webviews: plain TypeScript + **`@vscode-elements/elements`** web components + **`@vscode/codicons`**.
  Do **not** use `@vscode/webview-ui-toolkit` (deprecated). All colors from VS Code CSS variables.
- Tests: **vitest** for unit tests (no VS Code needed); `@vscode/test-cli` + `@vscode/test-electron` for a small
  extension-host smoke test (run under `xvfb-run` on Linux if available; skip gracefully if not).
- Lint/format: ESLint (typescript-eslint) + Prettier.
- Packaging: `@vscode/vsce` (Marketplace) and `ovsx` (Open VSX). Never actually publish — only package.
- State: **Docker is the source of truth.** Every sandbox container/volume/image carries labels:
  `ai-sandbox=1`, `ai-sandbox.id=<uuid>`, `ai-sandbox.name=<name>`, `ai-sandbox.config=<base64 JSON of SandboxConfig>`.

### Target file layout
```
.
├─ package.json            # manifest, contributes, scripts
├─ esbuild.mjs
├─ tsconfig.json
├─ media/
│  ├─ icon.png             # Marketplace icon (USER-PROVIDED, 256x256 PNG)
│  ├─ activitybar.svg      # Activity-bar icon (USER-PROVIDED or placeholder, monochrome SVG)
│  └─ walkthrough/         # images/markdown for the Getting Started walkthrough
├─ src/
│  ├─ extension.ts         # activate/deactivate, wiring only
│  ├─ docker/
│  │  ├─ cli.ts            # run(), stream(), JSON parsing, cancellation, error mapping
│  │  └─ detect.ts         # docker installed? daemon running? version? platform hints
│  ├─ sandbox/
│  │  ├─ types.ts          # SandboxConfig, SandboxState, Toolchain, AiTool …
│  │  ├─ labels.ts         # encode/decode labels
│  │  ├─ dockerfile.ts     # Dockerfile generator + config hash
│  │  ├─ runArgs.ts        # docker create args (security, mounts, limits, network, ports)
│  │  └─ manager.ts        # list/create/build/start/stop/restart/rebuild/remove + onDidChange events
│  ├─ catalog/
│  │  ├─ catalog.json      # curated AI tools (extensions + CLIs)
│  │  ├─ catalog.ts        # load/filter by registry
│  │  └─ registry.ts       # Marketplace & Open VSX search clients
│  ├─ editor/
│  │  ├─ detect.ts         # appName, registry kind, Dev Containers provider detection
│  │  ├─ devcontainers.ts  # open/attach a sandbox via Dev Containers
│  │  └─ codeserver.ts     # fallback: start code-server, open in browser/Simple Browser
│  ├─ ui/
│  │  ├─ treeView.ts       # "Sandboxes" view
│  │  ├─ statusBar.ts
│  │  ├─ terminal.ts
│  │  ├─ commands.ts       # all command registrations
│  │  └─ webviews/
│  │     ├─ panel.ts       # shared webview host (CSP, nonce, messaging, theming)
│  │     ├─ wizardPanel.ts
│  │     └─ dashboardPanel.ts
│  └─ webview/             # browser-side code (bundled separately)
│     ├─ shared/           # messaging bridge, styles.css, components
│     ├─ wizard/           # main.ts, steps/*.ts
│     └─ dashboard/
├─ test/unit/**            # vitest
├─ test/e2e/**             # extension-host smoke test
├─ test/docker/**          # optional real-docker integration tests (skipped if docker unavailable)
└─ docs/ (PLAN.md, DECISIONS.md, ARCHITECTURE.md)
```

---

## 3. Data model

```ts
type SandboxMode = 'per-project' | 'shared';
type NetworkMode = 'full' | 'none';
type UbuntuVersion = '24.04' | '22.04';
type Toolchain = 'node' | 'python' | 'go' | 'rust' | 'java' | 'dotnet' | 'php' | 'ruby' | 'build-essential';

interface AiToolRef { id: string; kind: 'extension' | 'cli'; } // id = publisher.name for extensions, catalog key for CLIs

interface SandboxConfig {
  id: string;               // uuid
  name: string;             // [a-z0-9-], unique, 2–40 chars → container name `ai-sandbox-<name>`
  mode: SandboxMode;
  folders: string[];        // absolute host paths (1 for per-project, 1..n for shared)
  ubuntu: UbuntuVersion;
  toolchains: Toolchain[];
  aiTools: AiToolRef[];
  extraAptPackages: string[];
  network: NetworkMode;
  resources: { cpus: number; memoryGb: number; pids: number };
  ports: number[];          // container ports → 127.0.0.1:<same or free>
  env: Record<string, string>;
  createdAt: string;
  schemaVersion: 1;
}

type SandboxState = 'not-built' | 'building' | 'stopped' | 'starting' | 'running' | 'error';
```

Volumes per sandbox: `ai-sandbox-<name>-home` → `/home/dev` (persists AI logins, shell history, caches).
Image tag: `ai-sandbox/<ubuntu>-<sha256(toolchains+aiCLIs+apt+uid) first 12>`.

---

## 4. UI / UX specification

Design principles: **native-looking** (VS Code theme variables, codicons, `@vscode-elements`), **calm**
(no modal spam; progress in place), **transparent** (always show what Docker command will run),
**keyboard-first & accessible** (focus order, `aria-*`, visible focus rings, works with high-contrast themes),
**every error is actionable** (button that fixes or explains).

### 4.1 Activity bar container "AI Sandbox" (icon: `media/activitybar.svg`)
- **Sandboxes** tree view:
  - Item = sandbox. Icon by state: running `$(vm-running)` green (`charts.green`), stopped `$(vm-outline)`,
    building `$(sync~spin)`, error `$(error)` red. Label = name; description = `running · my-app` / `stopped`.
  - Tooltip (MarkdownString): folders, Ubuntu version, toolchains, AI tools, network, limits.
  - Inline actions: ▶ Start / ■ Stop, `$(remote)` Open, `$(terminal)` Terminal.
  - Context menu: Open in Editor, Open Terminal, Dashboard, Start, Stop, Restart, Rebuild, Edit…, Duplicate, Copy
    `docker` command, Show Logs, Delete (confirm; option to also delete home volume).
  - Children (collapsible): Folders, Forwarded ports, AI tools.
  - Title bar: `$(add)` New Sandbox, `$(refresh)` Refresh, `$(gear)` Settings.
- **viewsWelcome** states:
  1. Docker not installed → text + [Install Docker] link per-OS + [Check again].
  2. Docker installed but daemon down → [Start Docker Desktop] (macOS/Windows: try `open -a Docker` / start
     process; Linux: show `sudo systemctl start docker` copy button) + [Check again].
  3. No sandboxes → short pitch + **[Create your first Sandbox]** button + link to walkthrough.
- Auto-refresh via `docker events --filter label=ai-sandbox=1` (debounced), plus manual refresh.

### 4.2 Setup Wizard (webview panel, `AI Sandbox: New Sandbox`)
Layout: left **stepper** (numbered steps with check marks, clickable for completed steps), right content
card, sticky footer with [Back] [Next] / [Create Sandbox]. Max width 880px, centered. Validation inline under
fields; Next disabled until valid. State persisted with `vscode.setState` so closing/reopening keeps progress.

1. **Welcome & Docker check** — live checklist: Docker CLI found ✓, Daemon running ✓, Version ✓, Editor
   detected (e.g. "Cursor · Open VSX · Dev Containers found / not found → code-server fallback will be used").
   Short explanation of isolation (3 bullets with icons).
2. **Project** — segmented control: *One sandbox per project* | *Shared workspace*. Folder picker(s)
   (uses `showOpenDialog` via message), "Use current workspace folder" shortcut, sandbox **name** (auto-slugged from
   folder name, editable, uniqueness check).
3. **Environment** — Ubuntu version radio cards (24.04 LTS recommended badge, 22.04 LTS). Toolchain **cards grid**
   (icon, name, version note), all unchecked by default. "Extra apt packages" tag input.
4. **AI tools** — search box + category chips (Agents, Chat/Assist, Autocomplete, CLI agents). Grid of cards:
   icon (from registry when available), name, publisher, one-line description, kind badge (Extension/CLI),
   availability badge for the current registry ("Not on Open VSX" → disabled with tooltip). **Nothing checked.**
   Typing a query also searches the live registry (debounced 300 ms) and appends "More from Marketplace/Open VSX".
   Selected count shown in footer.
5. **Resources & Security** — sliders with numeric inputs: CPUs (1..host cores), Memory (1..host GB), PIDs.
   Network radio: Full (default) / None (warning: AI tools that call APIs won't work). Ports list
   (add/remove). Read-only "Always on" list of security guarantees with check icons.
6. **Review** — summary cards per section with [Edit] links back to steps; collapsible **Generated Dockerfile** and
   **docker create command** (monospace, copy button). Primary button **Create Sandbox**.
7. **Build** — vertical progress list: Pull base image → Build image → Create volume → Create container →
   Start → Install editor extensions. Each row: spinner/check/error + duration. Expandable **live log** (streamed,
   auto-scroll, ANSI stripped). [Cancel] kills the build. On error: message + [Retry] [Copy log] [Open issue].
8. **Done** — success illustration (codicon), buttons: **[Open in Editor]** (primary), [Open Terminal],
   [Open Dashboard], [Close].

### 4.3 Sandbox Dashboard (webview, one per sandbox)
Header: name, state pill, primary actions (Open, Terminal, Start/Stop, Rebuild). Tabs:
**Overview** (folders, image, created, network, editor mode), **Resources** (live `docker stats` CPU/mem every 2 s,
limits), **AI Tools** (installed list; add more → rebuild/installs), **Logs** (container logs, follow), **Settings**
(edit config → "Rebuild required" banner).

### 4.4 Status bar
- Left item when the current window is **inside** a sandbox (remote container whose name starts with
  `ai-sandbox-` or env `AI_SANDBOX=1`): `$(shield) Sandbox: <name>` with tooltip and click → dashboard.
- When on the **host** and any known AI extension from the catalog is active locally: `$(warning) AI not sandboxed`
  (warningBackground) → click offers [Open in a Sandbox] / [Don't show again for this workspace].

### 4.5 Terminal
`AI Sandbox: Open Terminal` → `createTerminal({ name: '🛡 <name>', shellPath: 'docker', shellArgs: ['exec','-it',
'-u','dev','-w','/workspaces/<first>', '<container>', 'bash','-l'], iconPath: ThemeIcon('shield'), color:
ThemeColor('terminal.ansiGreen') })`. Starts the container first if stopped. Also a `terminal.profiles`
contribution "AI Sandbox" that quick-picks a sandbox.

### 4.6 Walkthrough
`contributes.walkthroughs` "Get started with AI Sandbox": Install Docker → Create sandbox → Open in editor →
Sign in to your AI tool inside the sandbox. Each step has media under `media/walkthrough/`.

### 4.7 Settings (`aiSandbox.*`)
`defaultUbuntu`, `defaultResources`, `defaultNetwork`, `dockerPath` (default `docker`), `openMode`
(`auto` | `devcontainers` | `code-server`), `showUnsandboxedWarning` (true), `codeServer.openIn`
(`external` | `simpleBrowser`).

---

## 5. Editor integration (how "Open" works)

`editor/detect.ts`:
- `vscode.env.appName`, `vscode.env.uriScheme` → editor kind (vscode, cursor, windsurf, vscodium, antigravity, other).
- Registry: Microsoft VS Code (`appName` contains "Visual Studio Code") → Marketplace; otherwise → Open VSX.
- Dev Containers provider: check `vscode.extensions.getExtension` for `ms-vscode-remote.remote-containers` and
  known fork equivalents (e.g. `anysphere.remote-containers`), **and** check `vscode.commands.getCommands()` for
  `remote-containers.attachToRunningContainer`. Record whatever is found; if a fork exposes a differently named
  command, add it to the detection table and to DECISIONS.md.

`editor/devcontainers.ts` (preferred):
1. Ensure the container is running.
2. Write an attached-container config so extensions install inside and the right folder/user is used:
   `<globalStorage of the Dev Containers extension>/nameConfigs/ai-sandbox-<name>.json` with
   `{ "workspaceFolder": "/workspaces/<first>", "remoteUser": "dev", "extensions": [ ...selected extension ids ] }`.
   (Derive the path from `context.globalStorageUri` → sibling folder of the provider's extension id.)
3. Open: `vscode.commands.executeCommand('vscode.openFolder', Uri.parse('vscode-remote://attached-container+' +
   hex(JSON.stringify({ containerName: '/ai-sandbox-<name>' })) + '/workspaces/<first>'), { forceNewWindow: true })`.
4. If step 2's path can't be determined, fall back to installing extensions after attach by running the remote
   server CLI inside the container (`~/.vscode-server/bin/*/bin/code-server --install-extension <id>` or the fork's
   equivalent server dir) and document it.
5. Shared mode: generate a `.code-workspace` inside the home volume listing all `/workspaces/*` folders and open that.

`editor/codeserver.ts` (fallback when no Dev Containers provider, or `openMode = code-server`):
- Image installs code-server (via its official install script, pinned version) **only** when this mode is needed.
- Start `code-server --bind-addr 0.0.0.0:8080` inside the container (port published to `127.0.0.1:<free>`),
  auth=password with random password from SecretStorage, extensions installed from Open VSX with
  `code-server --install-extension`.
- Open with `vscode.env.openExternal` or Simple Browser (setting). Show a notification with "Copy password".
- CLI agents are always usable from the sandbox terminal in every mode.

---

## 6. AI tools catalog (`src/catalog/catalog.json`)

Each entry: `{ key, name, kind: 'extension'|'cli', extensionId?, install?: string (shell for CLIs), category,
description, homepage, registries: ['marketplace','openvsx'] }`. Verify availability by querying the registries
at build time if network allows; otherwise mark both and resolve at runtime.

Seed list (verify ids; drop or fix any that don't resolve):
- Extensions: Claude Code (`anthropic.claude-code`), OpenAI Codex (`openai.chatgpt`), GitHub Copilot
  (`github.copilot`, `github.copilot-chat` — Marketplace only), Gemini Code Assist (`google.geminicodeassist`),
  Cline (`saoudrizwan.claude-dev`), Roo Code (`rooveterinaryinc.roo-cline`), Kilo Code (`kilocode.kilo-code`),
  Continue (`continue.continue`), Amazon Q (`amazonwebservices.amazon-q-vscode`), Tabnine (`tabnine.tabnine-vscode`),
  Codeium/Windsurf (`codeium.codeium`), Sourcegraph Cody (`sourcegraph.cody-ai`), Qodo Gen (`codium.codium`),
  Augment (`augment.vscode-augment`), Supermaven (`supermaven.supermaven`), Blackbox (`blackboxapp.blackbox`).
- CLIs: Claude Code CLI (`npm i -g @anthropic-ai/claude-code`), Codex CLI (`npm i -g @openai/codex`),
  Gemini CLI (`npm i -g @google/gemini-cli`), Aider (`pipx install aider-chat`), OpenCode, Goose, GitHub Copilot CLI.
  CLI entries declare the toolchain they need (node/python) → wizard auto-adds it with a note.

Live search: Marketplace `POST https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery`;
Open VSX `GET https://open-vsx.org/api/-/search?query=…`. Timeouts 5 s, failures → silent "search unavailable" hint.

---

## 7. Dockerfile generator rules

- `FROM ubuntu:<version>`; `ARG USER_UID USER_GID`; create user `dev` with that UID/GID (handle existing
  `ubuntu` user in 24.04 — rename or remove it).
- Base packages: `ca-certificates curl git wget unzip zip jq less nano vim-tiny procps locales tzdata openssh-client`
  (client only), `bash-completion`; set `LANG=C.UTF-8`; `ENV AI_SANDBOX=1`.
- Toolchains via official sources (Node LTS via NodeSource or tarball, Python3 + pip + venv + pipx, Go tarball,
  Rust via rustup as `dev`, Temurin JDK, .NET via Microsoft script, PHP, Ruby) — pin versions in a constants file.
- AI CLIs installed as `dev` with a user-local npm prefix (`~/.npm-global`) so no root is needed later.
- One `RUN` layer per toolchain for caching; clean apt lists.
- `USER dev`, `WORKDIR /workspaces`, `CMD ["sleep","infinity"]`.
- Deterministic output (sorted inputs) so the hash is stable. Unit-test snapshots for several configs.

---

## 8. Build phases (autonomous)

Rules for every phase:
1. Implement → write/extend tests → run `npm run check` (= typecheck + lint + unit tests + build) until green.
2. Tick the phase's boxes below, append any judgement calls to `docs/DECISIONS.md`.
3. `git add -A && git commit -m "phase N: <summary>"`.
4. Continue immediately with the next phase. Do not ask the user anything.

### Phase 0 — Scaffold & tooling
- [x] `git init`, `.gitignore`, `.vscodeignore`, MIT `LICENSE` (author Ahmad El-Khatib), `CHANGELOG.md`.
- [x] `package.json` manifest: name `ai-sandbox`, displayName `AI Sandbox`, publisher `ahmadteeb`, icon
      `media/icon.png`, categories (Other, AI, Machine Learning), keywords, repository
      `https://github.com/ahmadteeb/ai-sandbox`, `extensionKind: ["ui"]`, activation on view/commands.
- [x] esbuild config (extension + webviews), tsconfig strict, ESLint, Prettier, vitest, test-cli config.
- [x] Scripts: `build`, `watch`, `typecheck`, `lint`, `test`, `test:e2e`, `test:docker`, `check`, `package`
      (`vsce package`), `package:ovsx` (`ovsx` dry-run/package only).
- [x] Icon handling: if `media/icon.png` is missing, generate a placeholder 256×256 PNG (shield on dark rounded
      square) **without overwriting** an existing file; same for `media/activitybar.svg` (24×24 monochrome,
      `fill="currentColor"`). Add `scripts/check-icons.mjs` that warns (not fails) when placeholders are in use.
- [x] Hello-world activation compiles; `npm run check` green.

### Phase 1 — Docker layer
- [x] `docker/cli.ts`: `run(args, opts)` → `{stdout, stderr, code}`; `stream(args, onLine, token)`; JSON helpers
      (`--format '{{json .}}'`); typed errors (`DockerNotFound`, `DaemonDown`, `PermissionDenied`, `CommandFailed`).
- [x] `docker/detect.ts`: installed/running/version/OS/arch/host cpus & memory; Linux docker-group permission hint.
- [x] Unit tests with a fake spawn.

### Phase 2 — Sandbox core
- [x] `types.ts`, `labels.ts` (encode/decode + schemaVersion migration stub).
- [x] `dockerfile.ts` generator + hash; snapshot tests for ≥5 configs.
- [x] `runArgs.ts` with all security defaults; tests asserting forbidden mounts/flags never appear.
- [x] `manager.ts`: list (from labels), create (build → volume → create → start), start/stop/restart, rebuild
      (keeps home volume), remove (optional volume), logs, stats, events → `onDidChange`. Name validation.
- [x] Optional `test/docker` integration test: create a tiny sandbox, exec `id -u`, verify caps dropped
      (`grep Cap /proc/self/status`), verify no `/var/run/docker.sock`, then remove. Skipped if docker unavailable.

### Phase 3 — Native UI
- [x] Activity bar container + Sandboxes tree (states, icons, tooltips, children, inline + context menus).
- [x] viewsWelcome for the three states; Docker re-check command.
- [x] Commands palette entries (all prefixed "AI Sandbox:"), with `when` clauses so irrelevant ones hide.
- [x] Terminal integration + terminal profile.
- [x] Status bar (inside-sandbox indicator, unsandboxed-AI warning).

### Phase 4 — Webview foundation + Setup Wizard
- [x] `panel.ts`: strict CSP with nonce, `asWebviewUri`, typed message protocol (shared types), theme-aware CSS,
      retainContextWhenHidden only for build step.
- [x] Shared styles/components: stepper, card, radio cards, toggle cards grid, tag input, slider+number, code block
      with copy, progress list, badges, empty/error states.
- [x] Wizard steps 1–8 exactly as §4.2 including validation, persisted state, live build log, cancel, retry.
- [x] Edit flow: open wizard prefilled from an existing sandbox → "Rebuild required" summary.

### Phase 5 — AI catalog
- [x] `catalog.json` (§6) + loader + registry filter.
- [x] Live search clients (Marketplace / Open VSX) with timeout, cache, dedupe against catalog.
- [x] Wizard step 4 wired; CLI tools add required toolchains; tests for filtering and query parsing.

### Phase 6 — Open in editor
- [x] `editor/detect.ts` detection table + tests (mock appName/extensions/commands).
- [x] Dev Containers attach flow (§5) incl. nameConfigs + extensions, shared-mode workspace file.
- [x] code-server fallback (§5) incl. SecretStorage password, port allocation, open externally / Simple Browser.
- [x] `openMode` setting respected; clear notification explaining which mode was used and why.

### Phase 7 — Dashboard & polish
- [x] Sandbox Dashboard (§4.3) with live stats and logs.
- [x] Walkthrough (§4.6) with media.
- [x] Settings (§4.7) honored everywhere.
- [x] Accessibility pass (keyboard nav, aria labels, high-contrast theme check of CSS variables).
- [x] Error-message pass: every thrown error mapped to a friendly message + action.

### Phase 8 — Docs, packaging, QA
- [x] `README.md` (Marketplace-ready: hero, features, screenshots placeholders under `media/screenshots/`, how
      isolation works, requirements per OS, FAQ, security model, known limitations). No SVG images in README.
- [x] `docs/ARCHITECTURE.md` (module diagram in Mermaid, data flow, label schema).
- [x] `npm run check` green, `npm run test:e2e` green or cleanly skipped, `npm run package` produces
      `ai-sandbox-<version>.vsix`, `npm run package:ovsx` succeeds (no publish).
- [x] Final self-review against every section of this PLAN; fix gaps; final commit `release: v0.1.0`.

---

## 9. Definition of done
All boxes above ticked; `npm run check` exits 0; `npm run package` produces a `.vsix`; `docs/DECISIONS.md`
lists every judgement call; `git status` is clean.
