# AI Sandbox — instructions for Claude Code

You are building the **AI Sandbox** VS Code extension autonomously. The full spec and phase checklist is in
`docs/PLAN.md` — read it fully before doing anything, and re-read the current phase before each one.

## Working rules
- Work through the phases in `docs/PLAN.md` in order until the Definition of Done is met. Do not stop between
  phases and do not ask the user questions; nobody is watching.
- When something is ambiguous, choose the option that best fits the spec, write one line about it in
  `docs/DECISIONS.md`, and continue.
- After each phase: `npm run check` must pass → tick the boxes in `docs/PLAN.md` → commit `phase N: …`.
- If a step needs something unavailable here (no Docker daemon, no display for e2e, no network for registry
  checks), implement it fully, make the test skip cleanly with a clear message, note it in DECISIONS.md, move on.
- If you're resuming, check `git log` and the ticked boxes in `docs/PLAN.md` to see where you are.

## Hard constraints
- Never weaken the security defaults in PLAN §1 (no `--privileged`, non-root, cap-drop ALL; no docker.sock mount unless the owner enables the per-sandbox, off-by-default "Docker access" opt-in, which needs a confirmation).
- Never overwrite `media/icon.png` or `media/activitybar.svg` if they already exist — they are the user's icons.
- Never run `vsce publish` or `ovsx publish`. Packaging only.
- Don't use `@vscode/webview-ui-toolkit`. Use `@vscode-elements/elements` + VS Code CSS variables.
- Keep `src/extension.ts` thin; put logic in the modules listed in PLAN §2.

## Commands
- `npm run check` — typecheck + lint + unit tests + build (must be green before each commit)
- `npm run test:e2e` — extension-host smoke test (use `xvfb-run -a` on Linux if present)
- `npm run test:docker` — real Docker integration tests (skip if no daemon)
- `npm run package` — build the .vsix
