# Open a project in your editor

A sandbox holds your projects. Use **New Project** (creates a folder) or **Add Existing Project** (copies a folder in), then **Open in Editor** and pick one.

**Open in Editor** connects a new window *into* the container:

- With a **Dev Containers** extension (VS Code, Cursor, …) the window attaches to the container and your AI
  extensions install and run **inside** it.
- Without one, AI Sandbox starts **code-server** inside the container, reachable only from `127.0.0.1`, protected
  by a random password kept in your editor's secret storage.

CLI agents (Claude Code CLI, Codex CLI, Aider, …) always work from **AI Sandbox: Open Terminal**.
