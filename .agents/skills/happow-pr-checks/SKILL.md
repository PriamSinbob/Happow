---
name: happow-pr-checks
description: >-
  Run Happow's standard formatting, typecheck, unit test, build, and 380 px mobile UI preview
  verification before opening or updating a PR. Use when finalizing a Happow change or preparing
  a branch for push.
---

# Happow PR Verification

Follow the check cadence in `AGENTS.md`: in interactive sessions wait for the owner's green light before running the full suite; in per-PR/stacked runs verify before pushing.

## Steps

1. **Format check**
   - Check touched files first (avoids false positives on Windows when `core.autocrlf=true`):
     `pnpm exec prettier --check <space-separated-changed-files>`
   - On Linux/macOS or CI parity checks, run `pnpm format:check`.

2. **Static checks, tests, and build**
   - Run from the `happow/` repository root:
     `pnpm typecheck && pnpm test && pnpm build`
   - Run `pnpm launch:check --report` if `config/` or launch-gating logic changed.
   - Run `pnpm test:db` only when a local Postgres/PostGIS `DATABASE_URL` is configured (never against hosted Supabase or production).

3. **Mobile UI preview (380 px)**
   - Start the reference web app using seed data (works without a backend):
     `pnpm dev --port 5180 --strictPort` (matches `.claude/launch.json`).
   - Verify changed screens at 380 px portrait width (both light/day and night if theme tokens are involved) and test both Polish and English strings.

4. **Pre-push hygiene**
   - Confirm `git status -sb` has no unintended files or worktree leftovers.
   - If pushing only `AGENTS.md`, `CLAUDE.md`, or `README.md`, include `[skip ci]` in the commit message.
