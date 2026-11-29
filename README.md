<p align="center">
  <img src="media/icon.png" alt="AI Sandbox logo" width="128" />
</p>

<h1 align="center">🛡️ AI Sandbox — Isolated Docker Sandboxes for AI Coding Agents 🐳</h1>

<p align="center">
  <a href="https://code.visualstudio.com"><img src="https://img.shields.io/badge/VS%20Code-%E2%89%A5%201.90-007ACC?logo=visualstudiocode" alt="VS Code 1.90+" /></a>
  <a href="https://www.docker.com"><img src="https://img.shields.io/badge/Docker-CLI%20%2B%20Engine-2496ED?logo=docker" alt="Docker" /></a>
  <a href="https://www.typescriptlang.org"><img src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript" alt="TypeScript" /></a>
  <a href="#-installation--getting-started"><img src="https://img.shields.io/badge/Platform-Linux%20%7C%20macOS%20%7C%20Windows-FCC624?logo=linux" alt="Platform" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="License: MIT" /></a>
  <a href="https://github.com/ahmadteeb/ai-sandbox/releases"><img src="https://img.shields.io/github/v/release/ahmadteeb/ai-sandbox?color=FF6F00&logo=github" alt="GitHub Release" /></a>
</p>

<p align="center">
  <a href="https://www.buymeacoffee.com/ahmadteeb" target="_blank"><img src="https://img.shields.io/badge/Buy_Me_A_Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black" alt="Buy Me A Coffee" /></a>
</p>

**AI Sandbox** runs your AI coding agents inside a locked-down Docker container instead of on your machine. You create
**one sandbox** (Ubuntu plus the toolchains you choose), mount **one projects folder** into it, and open any project in
a new editor window attached to the container. AI extensions and CLI agents (Claude Code, Codex, Copilot, Gemini, Cline,
Aider, …) then run **inside** the sandbox. If an agent runs `rm -rf ~` or reads `~/.ssh`, it hits an empty container,
not your system.

It works in **VS Code** and its forks (**VSCodium, Cursor, Windsurf, Antigravity**, …). Developed and tested on Linux
with VSCodium; macOS and Windows are untested (see [Known limitations](#-known-limitations)).

![Setup wizard](media/screenshots/wizard-welcome.png)

---

## ✨ Key Highlights

- 🛡️ **Isolated by Default**: Non-root user, all Linux capabilities dropped, `no-new-privileges`, no Docker socket, no host home, CPU/memory/PID limits. Only the projects folder you choose is mounted.
- 🧩 **One Sandbox, Many Projects**: Pick a projects folder once. Each folder inside it is a project: **New Project** creates one, **Add Existing Project** copies one in, **Open in Editor** attaches a window to it.
- 🔌 **Built-In Editor Connection (No Extra Extension)**: In VSCodium and other forks AI Sandbox connects to the container by itself: it installs the editor's own server inside the sandbox and bridges to it. In Microsoft VS Code it uses the Dev Containers extension.
- ✏️ **Edit Everything Later**: Name, projects folder, Ubuntu version, toolchains, AI tools, apt packages, environment variables, limits, network and ports. Quick pickers for toolchains, AI tools and forwarded ports, plus the full wizard.
- 🧰 **Toolchains on Demand**: Node.js, Python, Go, Rust, Java, .NET, PHP, Ruby, **Flutter** and build essentials. Nothing is preinstalled; the sidebar shows what each sandbox has.
- 🤖 **AI Tools Catalog + Live Search**: About 20 curated extensions and CLI agents, plus live search of the Visual Studio Marketplace or Open VSX. Nothing is preselected, and tools your editor can't install are marked.
- 🌐 **Three Network Modes**: **Full** (default), **None** (offline), or opt-in **Host network** (no ports to open, less isolated). Forwarded ports bind to `127.0.0.1` only.
- 🐳 **Opt-In Docker Access**: Off by default. When you turn it on (with a confirmation), the sandbox gets the Docker CLI and your host's Docker socket so the AI can run and test containers. This is root-equivalent on your machine, so use it deliberately.
- 📊 **Live Dashboard**: CPU, memory and process usage, container logs, installed tools, and a settings tab with a "rebuild required" flow.
- 💻 **Integrated Terminal & Status Bar**: `docker exec` terminal as the non-root user, an "AI Sandbox" terminal profile, a `Sandbox: <name>` indicator inside a sandbox, and an **AI not sandboxed** warning when AI extensions run on your host.
- 🔑 **Separate AI Logins**: Each sandbox has its own home volume, so sign-ins never touch your host and survive rebuilds.
- 🔄 **Tag-Based Releases & Update Check**: Push a `v1.2.3` tag and GitHub Actions builds the VSIX and attaches it to the release; the extension checks daily for newer releases (can be turned off).

---

## 🔒 How Isolation Works

| | |
|---|---|
| **Filesystem** | Only the projects folder you choose is bind-mounted, at `/workspaces/<folder>` (each subfolder is a project). Your home folder, `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config` and `~/.gitconfig` are **never** mounted. |
| **User** | Everything runs as the non-root user `dev` (your UID/GID on Linux, so file ownership stays correct). There is no `sudo`. |
| **Privileges** | `--cap-drop=ALL`, `--security-opt=no-new-privileges`, never `--privileged`, no host PID/IPC namespaces, no devices. |
| **Docker socket** | Not mounted, unless you turn on **Docker access** for a sandbox (off by default, confirmation required). That gives the sandbox root-equivalent control of your machine. |
| **Resources** | CPU, memory and process (PIDs) limits on every sandbox (defaults: 2 CPUs, 4 GB, 512). |
| **Network** | *Full* (default), *None* (`--network none`), or opt-in *Host network* (`--network host`: no ports to open, but the sandbox can reach services on your localhost and what it listens on is reachable from your network; on Docker Desktop this is Docker's VM). Forwarded ports bind to `127.0.0.1` only. |
| **Logins** | A named volume `ai-sandbox-<name>-home` is mounted at `/home/dev`. Tokens and history stay there. |
| **Image** | Generated from a deterministic Dockerfile (Ubuntu + the toolchains you picked) and built locally. No build context is sent, so no host files reach the daemon. |

Docker is the source of truth: every container, volume and image carries `ai-sandbox*` labels, and the sandbox
configuration is stored in a container label.

---

## 🖼️ Feature Tour & Screenshots

### 🧙 1. Setup Wizard
A guided wizard checks Docker, shows which editor and registry were detected, and asks for the **projects folder** the
sandbox will see. Nothing else from your machine is mounted.

![Welcome step](media/screenshots/wizard-welcome.png)

![Projects folder step](media/screenshots/wizard-project.png)

---

### 🧰 2. Environment and Toolchains
Choose Ubuntu 24.04 or 22.04 and tick the toolchains to build in (Node.js, Python, Go, Rust, Java, .NET, PHP, Ruby,
Flutter, build essentials). Add extra apt packages and environment variables. Nothing is preinstalled.

![Environment step](media/screenshots/wizard-environment.png)

---

### 🤖 3. AI Tools
Pick extensions and CLI agents from the curated catalog, or search the live registry. Nothing is selected by default, and
tools your editor's registry doesn't have are marked and disabled. CLI agents add the runtime they need.

![AI tools step](media/screenshots/wizard-tools.png)

---

### 🔒 4. Resources, Network and Docker Access
Set CPU, memory and process limits, choose **Full**, **None** or **Host** network, forward ports, and decide whether the
sandbox may use your host Docker. The security guarantees that stay on are listed on the same page.

![Resources and security step](media/screenshots/wizard-resources.png)

---

### 📝 5. Review the Generated Dockerfile and Command
Before anything runs you can read the exact generated Dockerfile and the `docker create` command.

![Review step](media/screenshots/wizard-review.png)

---

### 🏗️ 6. Build With Live Progress
Pull, build, create volume, create container, start and install editor extensions, each with a status and duration, a
streamed log, **Cancel**, and **Retry / Copy log / Open issue** if something fails.

![Build progress with live log](media/screenshots/wizard-build.png)

---

### 📊 7. Sandbox Dashboard
Projects with **Open in editor**, **New project** and **Add existing project**, plus the container, image, toolchains,
network and ports. The **Resources** tab shows live CPU, memory and process usage, and the **Settings** tab edits limits,
network, ports and Docker access with a "rebuild required" flow.

![Dashboard overview](media/screenshots/dashboard-overview.png)

![Dashboard resources](media/screenshots/dashboard-resources.png)

![Dashboard settings](media/screenshots/dashboard-settings.png)

---

### 🗂️ 8. Sidebar, Projects and Editing
The **Sandboxes** view in the activity bar lists each sandbox with its **Projects**, **Toolchains**, **Forwarded ports**
and **AI tools**. Right-click a sandbox to start, stop, restart, rebuild, duplicate, show logs, delete, or edit
toolchains, AI tools and ports without opening the wizard. Changes recreate the container (open editor windows
disconnect); your projects, logins and home volume are kept.

---

## 🛠️ Feature Matrix Summary

| Area | Feature & Capability |
|---|---|
| **Sandboxes** | One sandbox with many projects; create, start, stop, restart, rebuild, duplicate, rename, delete (optionally with its home volume). |
| **Projects** | **New Project** (creates a folder), **Add Existing Project** (copies a folder in, never moves it), picker in **Open in Editor**. |
| **Editor Connection** | Built-in connection for VSCodium and other forks (server installed in the sandbox, bridged over `docker exec`); Dev Containers extension in Microsoft VS Code. |
| **Toolchains** | Node.js 22, Python 3, Go, Rust, Java (Temurin 21), .NET 8, PHP, Ruby, Flutter 3.50, build essentials. |
| **AI Tools** | Curated catalog of extensions and CLI agents, live registry search, CLI runtimes added automatically. |
| **Network** | Full, None, or Host network; forwarded ports on `127.0.0.1`; ports are hidden when the host network is chosen. |
| **Docker Access** | Optional host Docker socket plus Docker CLI and Compose plugin inside the sandbox. |
| **Dashboard** | Live `docker stats`, logs with follow, projects, tools, settings with "rebuild required". |
| **Environment** | Extra apt packages and `NAME=value` environment variables per sandbox. |
| **Updates** | Daily GitHub release check, per-version skip, **Check for Updates** command. |

---

## ⚙️ Installation & Getting Started

### 📋 Prerequisites

- **Docker** installed and running (Docker Engine, Docker Desktop, Colima or OrbStack). The `docker` CLI must be on your `PATH`, or set `aiSandbox.dockerPath`.
- **VS Code 1.90+ or a fork** (VSCodium, Cursor, Windsurf, Antigravity, …).
- On **Linux**, your user must be in the `docker` group (`sudo usermod -aG docker $USER`, then log in again).

---

### 📦 Installing the Extension

AI Sandbox is distributed as a `.vsix` file attached to each [GitHub release](https://github.com/ahmadteeb/ai-sandbox/releases).
It is not published to a marketplace yet.

```bash
# VS Code
code --install-extension ai-sandbox-<version>.vsix
# VSCodium
codium --install-extension ai-sandbox-<version>.vsix
# Cursor
cursor --install-extension ai-sandbox-<version>.vsix
```

Or in the editor: **Extensions** → **…** → **Install from VSIX…** and pick the file.

---

### 🚀 First Run

1. Open the **AI Sandbox** view in the activity bar and click **Create your first Sandbox** (or run **AI Sandbox: New Sandbox**).
2. Pick the folder that will hold your projects, then your toolchains and AI tools, review, and click **Create Sandbox**.
3. In the sandbox, use **New Project** or **Add Existing Project**, then **Open in Editor** and pick the project.
4. Sign in to your AI tool **inside** the sandbox.

The **Get started with AI Sandbox** walkthrough (Help → Welcome) covers the same steps.

**VSCodium and other forks:** the first **Open in Editor** offers to add `ahmadteeb.ai-sandbox` to `enable-proposed-api` in
your editor's `argv.json` (after you confirm; a `.ai-sandbox.bak` backup is made). Quit and reopen the editor once. The
editor server is downloaded from the editor's own release channel (the host needs internet, the sandbox does not). If
your fork's `product.json` has no `serverDownloadUrlTemplate`, set `aiSandbox.serverDownloadUrl` to its remote-server
`.tar.gz` URL (placeholders `${os}` `${arch}` `${commit}` `${version}` `${quality}`). **Microsoft VS Code** can't use the
built-in path and needs the *Dev Containers* extension.

---

### 🛠️ Building & Running from Source

```bash
# 1. Clone the repository
git clone https://github.com/ahmadteeb/ai-sandbox.git
cd ai-sandbox

# 2. Install dependencies
npm ci

# 3. Typecheck, lint, unit tests and build
npm run check

# 4. Optional: real Docker integration tests and the extension-host smoke test
npm run test:docker
npm run test:e2e

# 5. Build the .vsix
npm run package
```

---

## 🧩 Settings

| Setting | Default | Description |
|---|---|---|
| `aiSandbox.defaultUbuntu` | `24.04` | Ubuntu version preselected in the wizard (`24.04` or `22.04`). |
| `aiSandbox.defaultResources` | `{ "cpus": 2, "memoryGb": 4, "pids": 512 }` | Default limits for new sandboxes. |
| `aiSandbox.defaultNetwork` | `full` | `full` or `none`. |
| `aiSandbox.serverDownloadUrl` | _(empty)_ | Override the editor-server download URL for forks without one in `product.json`. |
| `aiSandbox.checkForUpdates` | `true` | Daily check of GitHub releases for a newer version. |
| `aiSandbox.dockerPath` | `docker` | Path to the docker CLI. |
| `aiSandbox.showUnsandboxedWarning` | `true` | Status bar warning when AI extensions run on the host. |

---

## ❓ FAQ

**Does it protect my projects?**
No. The AI can read and change everything in the projects folder you mount, because that's its job. Projects are separate
folders, but they share one sandbox, so one project's AI session can see the others. Use git (or a copy) for your work.
AI Sandbox protects **everything else** on your machine.

**Where are my AI logins stored?**
In the sandbox's home volume (`ai-sandbox-<name>-home`). They survive rebuilds and are deleted only when you choose
**Delete + home volume**.

**Can the AI use Docker on my machine (for testing)?**
Only if you opt in: **Edit → Resources & Security → Docker access → On** (or the dashboard Settings tab). The sandbox then
gets the Docker CLI and your host's Docker socket, so `docker ps`, `docker run` and `docker compose` act on your machine's
Docker. This is equivalent to full control of the machine: anything that can talk to Docker can start a container that
mounts your whole disk, and can see or delete your other containers and volumes. Keep it off unless you need it, and turn
it off afterwards. It works on Linux with the default socket (`/var/run/docker.sock` or `DOCKER_HOST=unix://…`); rootless
Docker and TCP hosts are not supported, and macOS/Windows are untested.

**Can I develop Flutter apps?**
Yes: tick **Flutter** under toolchains. It installs Flutter 3.50 (stable) plus the packages needed for `flutter build linux`
(clang, cmake, ninja, GTK 3). The sandbox has no screen, so test the UI in a browser with
`flutter run -d web-server --web-hostname 0.0.0.0 --web-port 3000` (forward port 3000 or use the host network). To see the
real Linux window, add `xvfb x11vnc novnc websockify` under *Extra apt packages* and view it through noVNC. The image is
large (a few GB). Android and iOS emulators don't run in the sandbox.

**Can I change a sandbox later?**
Yes, everything: name, projects folder, Ubuntu version, toolchains, AI tools, extra apt packages, environment variables,
limits, network and ports. Use **Edit** (dashboard or sandbox menu) for the full wizard, or the quick pickers **Edit
Toolchains…**, **Edit AI Tools…** and **Edit Forwarded Ports…**. Changes recreate the container; your projects, logins and
home volume are kept.

**Can I install more tools later?**
Yes. Inside the sandbox, `npm i -g`, `pipx install` and `cargo install` work without root. For system packages, edit the
sandbox, add them under *Extra apt packages*, and rebuild.

**Why is an extension marked "Not on Open VSX"?**
Forks of VS Code install extensions from Open VSX, and some publishers (such as GitHub Copilot) only publish to the
Microsoft Marketplace.

**Does it work with Podman?**
Not officially. If `podman` is docker-CLI compatible on your system, set `aiSandbox.dockerPath` to it.

---

## 🔐 Security Model

AI Sandbox assumes the AI agent may be careless or compromised and keeps it away from your host. It does **not** protect
against container escapes through kernel or Docker vulnerabilities, against what the agent does with the network in
*Full* or *Host* mode (it can reach the network and send your project files anywhere), or against anything you copy into
the sandbox yourself. Keep Docker up to date, and use **Network: None** for sensitive work that doesn't need cloud APIs.

The locked-down defaults are always on for new sandboxes. Two opt-ins loosen them, each with a warning: **Host network**
and **Docker access**.

---

## ⚠️ Known Limitations

- Tested on Linux with VSCodium. macOS and Windows are untested, and Docker access on them is untested.
- No allowlist/egress proxy yet: network is *Full*, *None* or *Host*.
- The built-in connection uses a VS Code *proposed* API, so this extension can't be published to the Microsoft Marketplace (Open VSX is fine) and only runs in editors that publish a remote server (`serverDownloadUrlTemplate` in `product.json`, e.g. VSCodium).
- Changing a sandbox's configuration rebuilds the image and recreates the container (the home volume is kept). There is no `sudo` inside the sandbox, so system packages must be added under *Extra apt packages*.
- The first build downloads Ubuntu packages and toolchains and can take several minutes.

---

## 🏗️ Technical Architecture

- **Language & Build**: TypeScript (strict) bundled with esbuild into one extension bundle plus browser bundles for the webviews.
- **Docker Access**: Spawns the `docker` CLI (so contexts, Docker Desktop, Colima and OrbStack just work). No Docker SDK.
- **Source of Truth**: Docker. Every container, volume and image carries `ai-sandbox*` labels, and the sandbox configuration lives in a container label.
- **Images**: Deterministic generated Dockerfile, tagged by a hash of the options, built from stdin with no build context.
- **UI**: Native tree view, status bar and terminal integration; webviews in plain TypeScript with `@vscode-elements/elements` and VS Code theme variables, under a strict CSP.
- **Editor Connection**: A remote authority resolver (`resolvers` proposed API) installs the editor's server in the sandbox, starts it on a unix socket and bridges a local TCP port over `docker exec -i`; Dev Containers is used in Microsoft VS Code.
- **Tests**: vitest unit tests, real-Docker integration tests, and an extension-host smoke test.
- **CI/CD**: A GitHub Actions workflow builds and attaches the `.vsix` to a release for every `v*` tag.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for module diagrams and data flow.

---

## 🚀 Releases & Updates

Pushing a tag builds the extension and attaches the `.vsix` to a GitHub release (`.github/workflows/release.yml`):

```bash
# add a "## 1.2.0" section to CHANGELOG.md first; it becomes the release notes
git tag v1.2.0 && git push origin v1.2.0      # tags like v1.3.0-beta.1 become pre-releases
```

The tag sets the version inside the package, so you don't edit `package.json` for a release. The workflow only builds
and uploads the VSIX; it never publishes to the Marketplace or Open VSX.

**Updating:** once a day AI Sandbox asks GitHub whether a newer release exists and offers to open its download page (no
data about you or your projects is sent; turn it off with `aiSandbox.checkForUpdates`, or run **AI Sandbox: Check for
Updates**). Download the `.vsix` and use **Install from VSIX…**. Pre-releases are not offered.

---

## ☕ Support & Donate

If you find **AI Sandbox** useful and would like to support its ongoing development, consider buying me a coffee!

<p align="left">
  <a href="https://www.buymeacoffee.com/ahmadteeb" target="_blank"><img src="https://img.shields.io/badge/Buy_Me_A_Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black" alt="Buy Me A Coffee" /></a>
</p>

---

## 📄 License

Distributed under the **MIT License**. See [LICENSE](LICENSE) for details.

```text
MIT License

Copyright (c) 2026 Ahmad El-Khatib (AhmadTeeb)
```
