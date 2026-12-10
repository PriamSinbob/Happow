# Happow — shared instructions for coding agents

This file is the shared instruction root for all coding agents (Claude Code, Antigravity/Gemini, Codex, Cursor, and others). Open the `happow/` repository root (containing `.git`) directly so directory-based discovery loads `AGENTS.md` and `.agents/skills/`.

## Read first

- `README.md` (direction, principles, repository layout) and `docs/ARCHITECTURE.md` before any work.
- `docs/PURPOSE.md` (owner decisions; overrides older docs where they differ) and `docs/PLAN.md` (build order).
- `docs/API.md` before touching `/api`; `docs/NATIVE.md` for anything the native apps depend on.
- `docs/DESIGN.md` for all UI work, and `docs/REDESIGN.md` before any redesign work.

## Product & architecture invariants

- **Native first, web as reference:** Happow is an Android app first, then iOS, built in separate repositories against this repository's API. This repository holds the server, database, ingest, config, and the web app. Never delete web or PWA functionality; new behaviour is built and tested here first.
- **One API for every client:** Apps, embeds, and the web read and write through `/api` and sign in with Supabase Auth; no client calls the database directly.
- **Never break an installed app:** Add fields and endpoints; never rename, remove, or change the meaning of existing ones. Shared wire shapes go in `packages/core/src/wire.ts`; every endpoint goes in `docs/API.md` with its test, and new tables go in `docs/ARCHITECTURE.md`.
- **Config, not code:** Every source, region, category, plan, and provider lives in `config/`; no city names or API keys in code. Apps read config from `GET /api/config`.
- **Time first:** Never merge recurring events into one; each date stays its own row and pin.
- **Secrets:** Only in GitHub Secrets or local `.env` files (never committed); keep `.env.example` current.
- **Contract tests:** Each data adapter gets a contract test against recorded fixtures in `packages/ingest/test/fixtures`; no live API calls in CI.
- **Mobile-first & bilingual:** UI is mobile-first (380 px), with Polish (`apps/web/src/i18n/pl.ts`) and English (`apps/web/src/i18n/en.ts`) strings from the start.
- **Design & icons:** UI follows `docs/DESIGN.md` (no `:hover`, no hex colours in `styles.css`). Reuse glyphs in `apps/web/src/glyphs.ts` where possible; new icons need the owner's OK first (record pending ones in `docs/LAUNCH.md` §5).
- **Backlog & launch:** Unbuilt ideas go in `docs/FUTURE.md`; launch to-dos go in `docs/LAUNCH.md`.
- **Test discipline:** Do not grow the test suite for its own sake—no tests that restate config values, repeat an assertion made at another layer, or pin CSS or SVG strings.

## Database & hosted environment safety

- Continue migration numbering sequentially after the latest file in `supabase/migrations/`. Add database integration tests in `scripts/*.db.test.ts` for new RPCs (run `pnpm test:db` only against a local `DATABASE_URL`).
- **Never run migrations, seeds, or ingest against hosted Supabase or production**, and never trigger GitHub workflows.
- **Never merge PRs, enable auto-merge, force-push, or modify GitHub, Cloudflare, or Supabase settings or secrets.**

## Multi-agent & worktree coordination

- Before editing, run `git worktree list` and `git status -sb` to see what other agents or branches are active. Never modify another agent's active worktree or uncommitted files.
- Never let two agents write the same shared files concurrently (`apps/web/src/App.tsx`, `apps/web/src/styles.css`, `apps/web/src/i18n/*`, `config/*`, `docs/*`).
- For parallel independent work, use a dedicated git worktree on its own branch, and check for migration number or `config/`/`docs/` collisions before opening a PR.
- Use `.agents/skills/happow-cross-review/SKILL.md` for unbiased second-LLM reviews of another agent's diff.

## Checks, preview & git workflow

- **Interactive sessions:** Formatting the files you touched is fine at any time, but run full checks (`pnpm format:check && pnpm typecheck && pnpm test && pnpm build`) once at the end when the owner gives the green light—every rerun costs time and money.
- **Per-PR / stacked-branch runs:** Run verification before opening or pushing each PR (see `.agents/skills/happow-pr-checks/SKILL.md`).
- **Windows `core.autocrlf=true`:** `pnpm format:check` can report line-ending warnings across unchanged files; verify your touched files with `pnpm exec prettier --check <files>` and note that in the PR.
- **UI preview:** `pnpm dev --port 5180 --strictPort` (matches `.claude/launch.json`) runs on bundled seed data without a backend; verify mobile changes at 380 px.
- **Commits & pushes:** Commit locally as you go and push once when ready (every push starts CI and a preview build). A push changing only doc/instruction files (`AGENTS.md`, `CLAUDE.md`, `README.md`) carries `[skip ci]`.
