# AI Sandbox

**Run AI coding agents inside an isolated Docker sandbox, not on your machine.**

AI Sandbox creates a locked-down Ubuntu container for each project, mounts **only** that project folder, and
connects your editor *into* the container. AI extensions and CLI agents (Claude Code, Codex, Copilot, Gemini,
Cline, Aider, …) then run inside the sandbox. If an agent runs `rm -rf ~` or reads `~/.ssh`, it hits an empty
container, not your system.

Works in **VS Code** and its forks (**Cursor, Windsurf, VSCodium, Antigravity**, …) on **Linux, macOS and Windows**.

![Setup wizard](media/screenshots/wizard-welcome.png)

---

## Features

- **Setup wizard**: pick a projects folder, Ubuntu version, toolchains and AI tools, check the generated Dockerfile and
  the exact `docker create` command, then build with live progress and logs.
- **Curated AI tools catalog** (~20 extensions and CLI agents) plus **live search** of the Visual Studio
  Marketplace (VS Code) or Open VSX (forks). Nothing is preselected. Tools your editor can't install are marked.
- **Open in Editor**: opens a new window attached to the container, so extensions install and run inside the
  sandbox. In VSCodium and other forks AI Sandbox connects by itself (no extra extension): it installs the
  editor's own server into the sandbox and bridges to it. This needs a one-time `enable-proposed-api` entry in
  `argv.json`, which the extension offers to add. In Microsoft VS Code it uses the Dev Containers extension.
- **Sandboxes view** in the activity bar: start, stop, restart, rebuild, duplicate, edit, show logs, delete.
- **Sandbox Dashboard**: live CPU, memory and process usage, container logs, installed AI tools, and settings
  with a "rebuild required" flow.
- **Integrated terminal** (`docker exec`) as the non-root `dev` user, plus an "AI Sandbox" terminal profile.
- **Status bar**: shows `Sandbox: <name>` inside a sandbox, and warns **AI not sandboxed** when AI extensions
  are active on your host.
- **Separate AI logins**: each sandbox has its own home volume, so sign-ins never touch your host and survive
  rebuilds.

![Review step: generated Dockerfile and docker command](media/screenshots/wizard-review.png)

## How isolation works

| | |
|---|---|
| **Filesystem** | Only the projects folder you choose is bind-mounted, at `/workspaces/<folder>` (each subfolder is a project). Your home folder, `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config`, `~/.gitconfig` and the Docker socket are **never** mounted. |
| **User** | Everything runs as the non-root user `dev` (your UID/GID on Linux, so file ownership stays correct). There is no `sudo`. |
| **Docker socket** | Never mounted — unless you turn on **Docker access** for a sandbox (off by default, confirmation required). That gives the sandbox root-equivalent control of your machine, so use it only for work you trust. |
| **Privileges** | `--cap-drop=ALL`, `--security-opt=no-new-privileges`, never `--privileged`, no host PID/IPC/network namespaces, no devices. |
| **Resources** | CPU, memory and process (PIDs) limits on every sandbox (defaults: 2 CPUs, 4 GB, 512). |
| **Network** | *Full* (default), *None* (`--network none`), or opt-in *Host network* (`--network host`, no ports to open, but the sandbox can reach services on your localhost and what it listens on is reachable from your network; on Docker Desktop this is Docker's VM). Forwarded ports bind to `127.0.0.1` only. |
| **Logins** | A named volume `ai-sandbox-<name>-home` is mounted at `/home/dev`. Tokens and history stay there. |
| **Image** | Generated from a deterministic Dockerfile (Ubuntu + the toolchains you picked) and built locally. No build context is sent, so no host files reach the daemon. |

Docker is the source of truth: every container, volume and image carries `ai-sandbox*` labels, and the sandbox
configuration is stored in a container label.

![Dashboard](media/screenshots/dashboard.png)

## Requirements

| OS | Docker | Notes |
|---|---|---|
| **Linux** | Docker Engine 20.10+ | Your user must be in the `docker` group (`sudo usermod -aG docker $USER`, then log in again). Sandboxes use your UID/GID. |
| **macOS** | Docker Desktop, Colima or OrbStack | The `docker` CLI must be on your `PATH` (or set `aiSandbox.dockerPath`). |
| **Windows** | Docker Desktop | Uses Docker Desktop directly. No WSL-specific setup is needed. |

**VSCodium and other forks:** the first **Open in Editor** offers to add `ahmadteeb.ai-sandbox` to
`enable-proposed-api` in your editor's `argv.json` (after you confirm; a `.ai-sandbox.bak` backup is made). Restart
the editor once. The editor server is downloaded from the editor's own release channel (needs internet on the
host, not in the sandbox). If your fork's `product.json` has no `serverDownloadUrlTemplate`, set `aiSandbox.serverDownloadUrl` to its remote-server `.tar.gz` URL (placeholders `${os}` `${arch}` `${commit}` `${version}` `${quality}`). **Microsoft VS Code** can't use this path and needs the *Dev Containers* extension.

## Getting started

1. Install and start Docker.
2. Open the **AI Sandbox** view in the activity bar and click **Create your first Sandbox** (or run
   **AI Sandbox: New Sandbox**).
3. Pick the folder that will hold your projects, then your tools, review, and click **Create Sandbox**.
4. In the sandbox, use **New Project** (creates a folder) or **Add Existing Project** (copies a folder in), then **Open in Editor** and pick the project. Sign in to your AI tool **inside** the sandbox.

The **Get started with AI Sandbox** walkthrough (Help → Welcome) covers the same steps.

![Build progress with live log](media/screenshots/wizard-build.png)

## Settings

| Setting | Default | Description |
|---|---|---|
| `aiSandbox.defaultUbuntu` | `24.04` | Ubuntu version preselected in the wizard (`24.04` or `22.04`). |
| `aiSandbox.defaultResources` | `{ "cpus": 2, "memoryGb": 4, "pids": 512 }` | Default limits for new sandboxes. |
| `aiSandbox.defaultNetwork` | `full` | `full` or `none`. |
| `aiSandbox.serverDownloadUrl` | _(empty)_ | Override the editor-server download URL for forks without one in `product.json`. |
| `aiSandbox.checkForUpdates` | `true` | Daily check of GitHub releases for a newer version. |
| `aiSandbox.dockerPath` | `docker` | Path to the docker CLI. |
| `aiSandbox.showUnsandboxedWarning` | `true` | Status bar warning when AI extensions run on the host. |

## FAQ

**Does it protect my projects?**
No. The AI can read and change everything in the projects folder you mount, because that's its job. Projects are separate folders, but they share one sandbox, so one project's AI session can see the others. Use git (or a copy) for the
project. AI Sandbox protects **everything else** on your machine.

**Where are my AI logins stored?**
In the sandbox's home volume (`ai-sandbox-<name>-home`). They survive rebuilds and are deleted only when you
choose **Delete + home volume**.

**Can the AI use Docker on my machine (for testing)?**
Only if you opt in: **Edit → Resources & Security → Docker access → On** (or the dashboard Settings tab). The sandbox then gets the Docker CLI and your host's Docker socket, so `docker ps`, `docker run` and `docker compose` act on your machine's Docker. Be aware that this is equivalent to full control of the machine: anything that can talk to Docker can start a container that mounts your whole disk, and can see or delete your other containers and volumes. Keep it off unless you need it, and turn it off afterwards. It works on Linux with the default socket (`/var/run/docker.sock` or `DOCKER_HOST=unix://…`); rootless Docker and TCP hosts are not supported, and macOS/Windows are untested.

**Can I develop Flutter apps?**
Yes: tick **Flutter** under toolchains. It installs Flutter 3.50 (stable) plus the packages needed for `flutter build linux` (clang, cmake, ninja, GTK 3). The sandbox has no screen, so test the UI in a browser with `flutter run -d web-server --web-hostname 0.0.0.0 --web-port 3000` (forward port 3000 or use the host network). To see the real Linux window, add `xvfb x11vnc novnc websockify` under *Extra apt packages* and view it through noVNC. The image is large (a few GB). Android and iOS emulators don't run in the sandbox.

**Can I change a sandbox later?**
Yes, everything: name, projects folder, Ubuntu version, toolchains, AI tools, extra apt packages, environment variables, limits, network and ports. Use **Edit** (dashboard or sandbox menu) for the full wizard, or the quick pickers **Edit Toolchains…**, **Edit AI Tools…** and **Edit Forwarded Ports…**. The **Toolchains** group in the sidebar shows what is installed. Changes recreate the container (open editor windows reconnect); your projects, logins and home volume are kept.

**Can I install more tools later?**
Yes. Inside the sandbox, `npm i -g`, `pipx install` and `cargo install` work without root. For system packages,
edit the sandbox (**Edit…**), add them under *Extra apt packages*, and rebuild.

**Why is an extension marked "Not on Open VSX"?**
Forks of VS Code install extensions from Open VSX, and some publishers (such as GitHub Copilot) only publish to
the Microsoft Marketplace.

**Does it work with Podman?**
Not officially. If `podman` is docker-CLI compatible on your system, set `aiSandbox.dockerPath` to it.

## Security model

AI Sandbox assumes the AI agent may be careless or compromised and keeps it away from your host. It does **not**
protect against container escapes through kernel or Docker vulnerabilities, against what the agent does with the
network in *Full* mode (it can reach the internet and send your project files anywhere), or against anything you
copy into the sandbox yourself. Keep Docker up to date, and use **Network: None** for sensitive work that doesn't
need cloud APIs.

The security defaults above are always on and cannot be turned off in this version.

## Known limitations

- No allowlist/egress proxy yet: network is either *Full* or *None*.
- The built-in connection uses a VS Code *proposed* API, so this extension can't be published to the Microsoft Marketplace (Open VSX is fine) and only runs in editors that publish a remote server (`serverDownloadUrlTemplate` in `product.json`, e.g. VSCodium).
- Changing a sandbox's configuration rebuilds the image and recreates the container (the home volume is kept).
  There is no `sudo` inside the sandbox, so system packages must be added under *Extra apt packages*.
- The first build downloads Ubuntu packages and toolchains and can take several minutes.

## Releases and updates

Pushing a tag builds the extension and attaches the `.vsix` to a GitHub release (`.github/workflows/release.yml`):

```bash
# add a "## 1.2.0" section to CHANGELOG.md first; it becomes the release notes
git tag v1.2.0 && git push origin v1.2.0      # tags like v1.3.0-beta.1 become pre-releases
```

The tag sets the version inside the package, so you don't edit `package.json` for a release. The workflow only builds
and uploads the VSIX; it never publishes to the Marketplace or Open VSX.

**Updating:** once a day AI Sandbox asks GitHub whether a newer release exists and offers to open its download page
(no data about you or your projects is sent; turn it off with `aiSandbox.checkForUpdates`, or run **AI Sandbox: Check for
Updates**). Download the `.vsix` and use Extensions → … → Install from VSIX. Pre-releases are not offered.

## License

[MIT](LICENSE) © Ahmad El-Khatib
