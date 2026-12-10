---
name: happow-cross-review
description: >-
  Perform an unbiased, read-only cross-agent code and plan review of a Happow branch or PR
  produced by another coding agent. Use when asked to review, audit, or give a second opinion on
  existing branches, stacked PRs, or diffs in Happow.
---

# Happow Cross-Agent Review

Use this skill when acting as a second model/agent reviewing changes written by another agent. Keep the review **read-only** unless explicitly asked to apply fixes.

## Steps

1. **Check active worktrees and branches first**
   - Run `git worktree list` and `git status -sb` from the `happow/` root.
   - Never modify or check out files inside another agent's active worktree. Inspect committed diffs with `git diff <base>..<branch>` and `git show <rev>:<path>`.

2. **Verify alignment with owner decisions and plan**
   - Compare the diff against `docs/PURPOSE.md` (which overrides older docs) and the relevant step in `docs/PLAN.md`.
   - Flag missing requirements, unrequested scope, or hardcoded defaults that belong in `config/`.

3. **Check API, wire contract, and documentation compatibility**
   - Confirm no existing fields or endpoints were renamed, removed, or given changed semantics.
   - Verify shared response/error shapes are in `packages/core/src/wire.ts`, new endpoints/fields are documented in `docs/API.md` with tests, and new tables are documented in `docs/ARCHITECTURE.md`.

4. **Check database, config, and Cloudflare Workers constraints**
   - Verify migration filenames continue sequentially without gaps or collisions across parallel branches.
   - Check RPCs for `security definer`, explicit `search_path`, and `service_role`-only grants.
   - Watch Cloudflare Workers Free limits (50 subrequests per request, ~10 ms CPU per cron tick—e.g. loops calling RPCs or `email.send` per item).
   - Verify config changes in `config/*.json` have matching Zod schemas in `packages/core/src/schemas.ts` (with safe bounds) and `packages/core/src/launch.ts` checks where relevant.

5. **Check UI, design rules, and bilingual strings**
   - Verify `docs/DESIGN.md` rules: mobile-first 380 px layout, no `:hover` and no hex colours in `apps/web/src/styles.css`, translated `aria-label` on icon-only controls.
   - Verify Polish (`apps/web/src/i18n/pl.ts`) and English (`apps/web/src/i18n/en.ts`) keys match.
   - Check whether any new icon/glyph was introduced without owner approval (if needed, it must be listed under `docs/LAUNCH.md` §5).

6. **Check cross-branch merge and interaction risks**
   - Check whether parallel branches (e.g. Phase 4 server work alongside Phase 1–3 UI steps) touch the same files (`App.tsx`, `schemas.ts`, `config/`, `docs/`, `packages/ingest/`).

## Output format

Report only verified issues from files/diffs actually inspected:

- **High-risk bugs / blockers** (with exact branch, file path, symbol, and impact)
- **Plan, compatibility, or design gaps**
- **Cross-branch / merge risks**
