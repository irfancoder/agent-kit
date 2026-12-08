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
| `packages/e2e`                                | e2e tests (`tests/*.e2e.ts`, Playwright, with `fixtures.ts`); `playwright.config.ts` starts the app for them |
| `packages/tsconfig`, `packages/oxlint-config` | Shared presets                                                                               |
| `.agent/`                                     | Agent-team coordination files (see below)                                                    |

## Commands

| Command                                         | Does                                                                                      |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `./.agent/init.sh`                              | From a fresh clone or worktree: install, write `.env`, start both dev servers, wait for `/healthz` |
| `./.agent/init.sh --e2e`                        | The same, but starts the production build the e2e tests run against (`packages/e2e/scripts/serve.sh`) |
| `pnpm dev`                                      | Start web (http://127.0.0.1:3000) and api (http://127.0.0.1:3001)                         |
| `pnpm typecheck` / `pnpm lint` / `pnpm format`  | Type checks, Oxlint, oxfmt (write)                                                        |
| `pnpm test`                                     | Unit tests (Rstest)                                                                       |
| `pnpm e2e`                                      | All e2e tests, in parallel. Uses the app already running on `.env`'s ports, or builds and starts one (and stops it after) |
| `pnpm e2e:smoke`                                | Only the `@smoke` e2e tests (pre-push runs them, then the branch's changed e2e tests)     |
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
| `feature_list.json`     | Created by the Planner. Only the Reviewer flips `passes`. Items are never deleted or reworded. Must match `feature_list.schema.json` (`pnpm check:agent`) |
| `PROGRESS.md`           | Append-only, one line per run: `date \| role \| ticket \| what changed \| what's next`                                                                      |
| `STATUS`                | One of `RUNNING`, `DONE`, `BLOCKED`. Only the Lead writes it                                                                               |
| `COMPONENTS.md`         | The headless component library: where its docs are and how it's styled                                                                                     |
| `DESIGN.md`             | Tokens, scale, mood, the design review and the design ticket's steps. Read by the Builder and the Reviewer                                                |
| `SECURITY_CHECKLIST.md` | Every PR is checked against it                                                                                                                             |
| `init.sh`               | One idempotent command from a fresh clone                                                                                                                  |
| `project.json`          | How `init.sh` runs the app: `install`, `dev`, and `health` (a URL that answers once it's up); optional `e2e` serves the production build for e2e runs (`init.sh --e2e`), and `seed` fills a fresh database with demo data |

Each feature's review state, `passes` and `attempts`, is in `state/<id>.json`, which only the Reviewer writes; a feature with no file hasn't passed and has no attempts. `PROGRESS.md` and `DECISIONS.md` merge line by line (`.gitattributes`), so two PRs that both append never conflict there.

`product/` is the product layer: what the app does now, in plain language, for people who don't read code. One file per feature (`features/<id>.yaml`), plus `roles.yaml` and `glossary.yaml`; the `product-translate` skill (`.claude/skills/product-translate/`) holds the format and the writing rules. A change to what users see or can do updates it in the same PR, and a feature list item's `product` names the files it changes. For how the product behaves, read it first, and the code only when it can't answer.

The tool that runs the agents (`crew` or `team` on homenix) brings its own commands for these files. Without one, read and edit them by hand, following the rules above.

## Rules for agents

1. **Never commit or push to `main`.** Every change goes through a short-lived branch (`feat/<id>` or `fix/<id>`) and a PR. Use Conventional Commits (`feat: …`, `fix: …`, `chore: …`).
2. **Never use `--no-verify`** on commit or push, and never disable or edit hooks to get past them. Fix the failure.
3. **e2e tests** are Playwright (`@playwright/test`): find elements by role and accessible name (`getByRole`), never by CSS class or test id, and assert what the user sees with `expect`. Tag a test `@smoke` (`{ tag: '@smoke' }`) only if it covers a core journey; keep the smoke set to a few fast tests, since pre-push runs it on every push that changes code. Pre-push also runs the e2e tests your branch changed, or whose imports it changed (Playwright's `--only-changed`), so a pushed branch has passed its own e2e tests.
4. **e2e tests run in parallel, on one database,** so each must be safe beside the others: import `test` and `expect` from `packages/e2e/fixtures.ts`, name what you create with `uniqueName()`, and assert only on your own records, never on a count or a whole list.
   A test that changes global state (settings, deleting everything) is tagged `@serial` (`{ tag: '@serial' }`); those run one at a time, after the rest. Keep them rare: a scoped run (a file, `--grep`) runs them all too, unless it passes `--no-deps`.
   `PW_WORKERS` sets the number of workers (default 4; crew runs scoped runs with 2). Once the app has a login, sign in once in a `setup` project that saves `storageState`, and make the other projects depend on it.
5. **If a change alters a flow,** update its e2e test in the same PR. Never delete, skip or weaken a test to make the suite pass.
6. **API changes start in `packages/contracts`.** `/openapi.json` must show the change.
7. **Every new env var** goes into the env schema and `.env.example`.
8. **Read the `.agent/` state before working** (`STATUS`: stop if it's `DONE` or `BLOCKED`), and append a line to `PROGRESS.md` before stopping.
