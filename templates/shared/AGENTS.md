# Kit App

Guide for people and agents working in this repo. Scaffolded by agent-kit.

## Layout

| Path                                          | What it is                                                                                   |
| --------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `apps/web`                                    | React 19 SPA: Rsbuild, TanStack Router (file-based, `src/routes`) and Query, ky, Tailwind v4 |
| `apps/web/src/components/ui`                  | Wrappers around the headless component library (see `.agent/COMPONENTS.md`)                  |
| `apps/web/src/styles/tokens.css`              | Design tokens, and the Tailwind utilities they make                                          |
| `apps/web/src/i18n`                           | Typed `t()` messages: `en.ts` (source of truth) and `ms.ts`                                  |
| `apps/api`                                    | The api (see `apps/api/src/app.ts`), with Valibot validation, Pino logs, Kysely              |
| `packages/contracts`                          | Valibot schemas and the one route map shared by web and api; generates `/openapi.json`       |
| `packages/e2e`                                | e2e tests (`tests/*.e2e.ts`) and the committed replay cache (`.e2e/cache`)                   |
| `packages/tsconfig`, `packages/oxlint-config` | Shared presets                                                                               |
| `.agent/`                                     | Agent-team coordination files (see below)                                                    |

## Commands

| Command                                         | Does                                                                                      |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `./.agent/init.sh`                              | From a fresh clone or worktree: install, write `.env`, start both dev servers, wait for `/healthz` |
| `pnpm dev`                                      | Start web (http://127.0.0.1:3000) and api (http://127.0.0.1:3001)                         |
| `pnpm typecheck` / `pnpm lint` / `pnpm format`  | Type checks, Oxlint, oxfmt (write)                                                        |
| `pnpm test`                                     | Unit tests (Rstest)                                                                       |
| `pnpm e2e`                                      | e2e tests. Starts the database, api and web itself                                        |
| `pnpm --filter @kitapp/e2e e2e:record`          | Re-record agent steps (needs a model, see `packages/e2e/e2e.config.ts`)                   |
| `pnpm exec lefthook run pre-commit --all-files` | Run a hook by hand                                                                        |

API docs: http://127.0.0.1:3001/docs (Scalar) and `/openapi.json`.

## Conventions

- **Dependencies:** every third-party version is pinned once, in the `catalog:` of `pnpm-workspace.yaml`. Packages use `"catalog:"`. Renovate updates them.
- **API:** a change starts in `packages/contracts/src/routes.ts` (route + schemas). The api registers it with `defineRoute`, which validates the request and the response against the contract. `/openapi.json` must show the change.
- **Errors:** every api error has the shape `{ "error": { "code", "message", "details"? } }`.
- **Env:** a new env var goes into the env schema (`apps/api/src/env.ts`) and `.env.example`. The api refuses to start on a missing or bad value.
- **Design:** the look is set once, in the design ticket ("Setting the look" in `.agent/DESIGN.md`, with the impeccable skill), and locked in `apps/web/DESIGN.md`. Every UI ticket after it follows that file and gets the design review in `.agent/DESIGN.md`.
- **UI:** components come from `@/components/ui/*`, wrappers around the headless library described in `.agent/COMPONENTS.md` (where its docs are and how it's styled). Need another component? Add a wrapper there, following that file. Style with Tailwind utilities on the token names (`bg-paper`, `text-muted`, `rounded-card`) and the components' state attributes (`data-pressed:`, `data-open:`); there is no Tailwind palette, no raw values and no `dark:` variant (colours are `light-dark()` tokens). Shared app pieces (`Card`, `EmptyState`) live in `src/components`; reuse them rather than repeating their classes. Name every control. Read `.agent/DESIGN.md` first.
- **Copy:** user-facing text goes through `t()`; add the key to `en.ts` and `ms.ts`.
- **Database:** Kysely, no ORM. Add a migration file and list it in the migrations map; migrations run on boot.
- **Worktrees:** each git worktree has its own `.env`, written by `scripts/env.ts` on first run: its own database on the shared Postgres server and its own ports. After `.env.example` changes, run `node scripts/env.ts --force`. Don't edit `.env` by hand, copy it between checkouts, or point a worktree at another checkout's database.

## Agent team files (`.agent/`)

| File                    | Rule                                                                                                                                                       |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BRIEF.md`              | The Lead pastes the owner's brief here word for word                                                                                                       |
| `GOAL.md`               | Written by the Planner, then frozen. The Lead may only add clarifications                                                                                  |
| `SPEC.md`               | Written by the Planner                                                                                                                                     |
| `DECISIONS.md`          | Append-only: `YYYY-MM-DD — decision — reason`                                                                                                              |
| `feature_list.json`     | Created by the Planner. Only the Evaluator flips `passes`. Items are never deleted or reworded. Must match `feature_list.schema.json` (`pnpm check:agent`) |
| `PROGRESS.md`           | Append-only, one line per run: `date \| bot \| ticket \| what changed \| what's next`                                                                      |
| `STATUS`                | One of `RUNNING`, `PAUSED_LIMIT`, `DONE`, `BLOCKED`. Only the Lead writes it                                                                               |
| `COMPONENTS.md`         | The headless component library: where its docs are and how it's styled                                                                                     |
| `DESIGN.md`             | Tokens, scale, mood, the design review and the design ticket's steps. Read by the Builder and the Evaluator                                                |
| `SECURITY_CHECKLIST.md` | Every PR is checked against it                                                                                                                             |
| `init.sh`               | One idempotent command from a fresh clone                                                                                                                  |

Use `pnpm agent` rather than reading or editing these files by hand:

- `pnpm agent status` gives a short summary: the status, the next ready feature, retries, `HEAD` and the last five `PROGRESS.md` lines. If it prints `STOP`, stop the run.
- `pnpm agent show <id>` prints one feature.
- `pnpm agent pass <id> [note]` and `pnpm agent unpass <id> [note]` set `passes` and log it. Only the Evaluator runs these.
- `pnpm agent fail <id>` counts a failed attempt. When it prints `REPLAN`, send the feature back to the Planner.
- `pnpm agent log '<bot> | <ticket> | <what changed> | <what's next>'` appends a `PROGRESS.md` line and adds the date for you.
- `pnpm agent pause <reset time, ISO UTC>` pauses every worktree until a model limit resets.

## Rules for agents

1. **Never commit or push to `main`.** Every change goes through a short-lived branch (`feat/<id>` or `fix/<id>`) and a PR. Use Conventional Commits (`feat: …`, `fix: …`, `chore: …`).
2. **Never use `--no-verify`** on commit or push, and never disable or edit hooks to get past them. Fix the failure.
3. **e2e tests:** use agent steps (`agent.act`) to get through flows, and `expect` assertions to decide pass or fail. `agent.assert` must never be a test's only check.
4. **If a change alters a flow,** re-record that test's replay cache on purpose (`e2e:record`) and commit the cache in the same PR. Never delete a test to make the suite pass.
5. **API changes start in `packages/contracts`.** `/openapi.json` must show the change.
6. **Every new env var** goes into the env schema and `.env.example`.
7. **Run `pnpm agent status` before working,** and log a line with `pnpm agent log` before stopping.
