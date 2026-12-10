# Happow — instructions for Claude Code

@AGENTS.md

All shared project rules, architecture invariants, multi-agent coordination rules, and verification procedures live in `AGENTS.md` and `.agents/skills/` (`happow-cross-review`, `happow-pr-checks`). Read `AGENTS.md` first.

Claude Code–specific notes:

- `.claude/launch.json` defines the `web` preview configuration (`pnpm dev --port 5180 --strictPort`).
- `.claude/settings.json` sets the default effort level and MCP deny list.
- Commit locally as you go and push once on the owner's green light; a push that changes only `CLAUDE.md`, `AGENTS.md`, or `README.md` carries `[skip ci]`.
