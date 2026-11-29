# Changelog

Releases are cut by pushing a tag like `v1.2.3`; the workflow builds the VSIX and attaches it to the GitHub release.
Add a `## <version>` section here before tagging; it becomes the release notes.

## 0.1.0

- Isolated Docker (Ubuntu) sandboxes for AI-assisted development: one sandbox holds many projects.
- Setup wizard and dashboard; edit everything later (name, toolchains, AI tools, packages, environment, limits, network, ports).
- Toolchains including Flutter; curated AI tools catalog with live Marketplace / Open VSX search.
- Opens projects in a new window attached to the container: built-in connection for VSCodium and other forks
  (no extra extension), Dev Containers extension in Microsoft VS Code.
- Network: Full, None, or opt-in Host network. Opt-in Docker access (host Docker socket, off by default).
- Update check against GitHub releases (can be turned off).
