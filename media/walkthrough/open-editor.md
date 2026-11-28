# Open the sandbox in your editor

**Open in Editor** connects a new window *into* the container:

- With a **Dev Containers** extension (VS Code, Cursor, …) the window attaches to the container and your AI
  extensions install and run **inside** it.
- Without one, AI Sandbox starts **code-server** inside the container, reachable only from `127.0.0.1`, protected
  by a random password kept in your editor's secret storage.

CLI agents (Claude Code CLI, Codex CLI, Aider, …) always work from **AI Sandbox: Open Terminal**.
