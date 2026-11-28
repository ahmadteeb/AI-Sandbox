# How to run the autonomous build

## 1. Prepare (2 minutes)
1. Copy this whole folder somewhere, e.g. `~/projects/ai-sandbox`.
2. Put your icons in `media/` (see `media/PUT-YOUR-ICONS-HERE.md`).
3. Make sure **Node 20+**, **git** and **Docker** are installed, and Docker is running (it's used for the
   integration tests).
4. Sign in to Claude Code once interactively: run `claude` in the folder and complete login.

## 2. Start it — choose one

### Option A: interactive window, unattended (recommended)
```bash
cd ~/projects/ai-sandbox
claude --permission-mode auto
```
Then paste this single line:
```
/goal Every checkbox in docs/PLAN.md is ticked, `npm run check` exits 0, `npm run package` produces a .vsix, and `git status` is clean. Follow CLAUDE.md. Never ask me questions.
```
`/goal` keeps Claude working turn after turn until the condition holds. Auto mode removes the per-tool
approvals. You can leave it running and check progress anytime by typing `/goal`.

### Option B: fully headless (no window)
```bash
cd ~/projects/ai-sandbox
claude -p "/goal Every checkbox in docs/PLAN.md is ticked, \`npm run check\` exits 0, \`npm run package\` produces a .vsix, and \`git status\` is clean. Follow CLAUDE.md. Never ask questions." \
  --permission-mode auto --permission-prompts none \
  --output-format stream-json --verbose > build-log.jsonl
```

If `auto` mode isn't available on your plan, use `--permission-mode acceptEdits` instead. The allow-list in
`.claude/settings.json` already covers npm, git, docker and so on.

## 3. If it stops
- Usage limit hit: it pauses and resumes when the limit resets (interactive), or run `claude --continue` (the
  goal is restored).
- Anything else: `claude --continue`, then paste the `/goal` line again. Progress is tracked in the ticked boxes
  and the git commits, so it picks up where it left off.

## 4. When it's done
- Install the result: `code --install-extension ai-sandbox-0.1.0.vsix` (or the equivalent in Cursor or Antigravity).
- Read `docs/DECISIONS.md` to see every choice it made on its own.
- Publishing is up to you: `npx @vscode/vsce publish` and `npx ovsx publish` (tokens required).

> Tip: since this whole project is about not trusting AI with your machine, consider running this build inside a
> plain Docker or dev container too.
