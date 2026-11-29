# Create a sandbox

The setup wizard walks you through:

1. **Projects folder** — the one folder the sandbox can see, mounted at `/workspaces/<folder>`. Each folder inside it is a project.
2. **Environment** — Ubuntu 24.04 or 22.04 plus the toolchains you need (Node, Python, Go, Rust, …).
3. **AI tools** — extensions and CLI agents to install *inside* the sandbox. Nothing is preselected.
4. **Resources & Security** — CPU / memory / process limits and network mode.

You always see the generated Dockerfile and the exact `docker create` command before anything runs.
