# WP0 findings

Research behind the template, recorded on 2026-11-27. Each answer was checked by
running the tool in a scaffolded project, not only by reading docs.

## Decisions on the open questions

| Question | Answer |
| --- | --- |
| Brand palette and type | None in agent-kit: projects start neutral (greys, system type, the 1.2 app scale) and get their own look in a design ticket, with the impeccable skill. Values live in the template's `apps/web/src/styles/tokens.css`. |
| Default UI language | English and Bahasa Melayu from day one: `en.ts` (source of truth) and `ms.ts`, typed `t()` and `tCount()` (Intl.PluralRules). |
| Cloudflare database | Both, chosen at scaffold time: `--db hyperdrive` (default: Postgres through Hyperdrive, same Kysely migrations as the Node variant) or `--db d1` (D1/SQLite with kysely-d1 and SQL migrations). |
| SECURITY_CHECKLIST.md | A starter version is in `templates/shared/.agent/SECURITY_CHECKLIST.md`. Irfan supplies the final text. |
| e2e | Playwright (`@playwright/test`) since v0.4.0 (issue #21). Until then the template used e2e.com's agent steps with a committed replay cache; see the e2e section. |
| Hosting | Public repo `irfancoder/agent-kit` (it started private); only Irfan can push. Projects it creates are private repos. |

## Pinned versions

Every third-party version is pinned once, in the `catalog:` of
`templates/shared/pnpm-workspace.yaml`. pnpm 12 refuses versions younger than
its `minimumReleaseAge` (24 hours), so versions published in the last day were
pinned to the release before. Renovate waits 3 days (`minimumReleaseAge`).

## e2e

Docs: [Playwright test](https://playwright.dev/docs/intro), [webServer](https://playwright.dev/docs/test-webserver), [tags](https://playwright.dev/docs/test-annotations#tag-tests).

- **Why Playwright, not agent steps (v0.4.0, issue #21):** the template first used e2e.com, where `agent.act` steps are done once by Claude Code over ACP and replayed from a committed cache, with `--strict-cache` on pre-push. Every recorded step was a fixed action that one `getByRole(...)` line does, a UI change failed the push until someone re-recorded with a model, and four young packages came with it.
- **How the app under test is started:** `webServer` in `playwright.config.ts` waits for `/api/healthz` through the web server on `.env`'s `WEB_PORT`, with `reuseExistingServer: true`: a running app (`pnpm dev`, `init.sh`, `init.sh --e2e`) is used as it is. Otherwise it runs `scripts/serve.sh`, which builds the web app (`rsbuild build`), serves it with `rsbuild preview` (its `server.proxy` forwards `/api` as the dev server's does, and it falls back to `index.html` for client routes), and starts the api (Node: `node src/server.ts`; Workers: `wrangler dev`, the only local runtime) on `.env`'s ports and database. Playwright stops it with SIGTERM, which serve.sh traps to stop both servers. Two checkouts still run at once, since each has its own `.env` ports and database. (Before 2026-12-06 the config picked free ports per run and serve.sh made a fresh database, run on one worker, with `rsbuild dev`.)
- **Parallel workers, one database (2026-12-06):** `fullyParallel`, `workers` from `PW_WORKERS` (default 4; Playwright refuses a string that isn't a percentage, so it's a `Number()`), `retries: 0`. Isolation is per worker on the checkout's one database, not a database per worker: tests name their records with `fixtures.ts`'s `uniqueName()` (the worker's `parallelIndex`, the time and a counter) and never assert counts. Tests that change global state are `@serial`, in a `serial` project with `workers: 1` (a per-project option since Playwright 1.52) that is the `teardown` of the `parallel` project, so they run alone after it. Checked on 1.65.1: as a `dependencies` entry instead, running only a `@serial` test's file (or `--only-changed`) ran every parallel test first, since CLI filters don't apply to a dependency; a teardown is pulled into any filtered run of the parallel project instead (a file, `--grep @smoke`), which `--no-deps` stops, so `e2e:smoke` and pre-push's `--only-changed` run pass it. `rsbuild preview` moves to the next free port if `.env`'s is taken, so `server.strictPort` is on: a second app on the wrong port would be found by nothing. A preview build of the template (sqlite, d1) ran the suite with `--repeat-each=3` on 4 workers in about 4 to 7 seconds.
- **Smoke and full:** pre-push runs `--grep @smoke`; the Reviewer runs the whole suite.
- **Browsers:** `pnpm --dir packages/e2e exec playwright install --only-shell chromium` (the headless shell only, cached per machine). On NixOS it runs through nix-ld; Playwright's own host check uses `ldd`, which can't see nix-ld's libraries, so homenix sets `PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1`.

## Components and styling

Docs: [Base UI](https://base-ui.com) and [ui-sdk](https://ui-sdk.dev/docs) (both also ship their docs in `node_modules`), [Tailwind v4](https://tailwindcss.com/docs).

Components are styled with Tailwind on the tokens (not CSS-in-JS), and every colour, font
and radius comes from `tokens.css`.

**Two headless libraries, chosen with `--ui`.** Pages import wrappers from
`@/components/ui/*` (button, field, input, toggle, toast) with the same props either way,
so only `templates/ui/<library>/` differs: its `ui.json` (packages, catalog versions and
Renovate rule, which the CLI merges into the project, so a project carries only the
library it chose), `global.css`, the wrappers and `.agent/COMPONENTS.md`. The colour-scheme
rules and base styles are in a shared `app.css`, so `tokens.css` holds only design values.

- **Base UI** (`@base-ui/react` 1.9.0, MIT) is the default: stable, from the Radix and
  Material UI teams. It renders no styles; the wrappers carry Tailwind classes, with the
  shared control shape and focus ring in `styles.ts`. It wraps every Base UI component;
  the shared app code uses only the five above, which ui-sdk also has. Classes merge with
  shadcn's [`cn`](https://github.com/shadcn-ui/cn) (`cn` 0.5.2, MIT, no dependencies; it
  replaces clsx + tailwind-merge), set up in `styles.ts` with the token radius and shadow
  names it can't tell apart on its own. Its toasts use a global manager
  (`Toast.createToastManager()`), so `toast.error()` works from anywhere. It doesn't set
  `data-slot`.
- **ui-sdk** (`@ui-sdk/react` + `@ui-sdk/core` 0.1.0-beta.17, Apache-2.0) is the option:
  in beta and shipping often. Its `web.css` gives every component a look and reads only
  `--ui-*` variables, which `global.css` points at the tokens. It puts `data-slot` on
  every part, and a source scan can't see its focus or pressed styles in `node_modules`. Its agent bridge (`createAgent`,
  WebMCP) isn't wired in.

**Tailwind v4** through `@tailwindcss/postcss` (Rsbuild picks up `postcss.config.mjs`).
`tokens.css` uses Tailwind's `@theme static` layout for colours, fonts, text, radii,
shadows and eases, with `--color-*: initial` so Tailwind's palette doesn't exist, and no
`--spacing-*` names.

**Colour scheme:** a small module of the template's own (`lib/color-scheme.ts`) writes
`data-color-scheme` on `<html>` (`system`, `light`, `dark`) and stores the choice;
`rsbuild.config.ts` puts a one-line script in `index.html` so the saved scheme applies
before the first paint. Rsbuild's Lightning CSS rewrites `light-dark()` into its
`--lightningcss-light/dark` fallback and defines those variables only in rules that
declare `color-scheme`. So `app.css` declares it for every scheme: without that rule every
colour is invalid.

**Gotcha:** Rsbuild 2 compiles dynamic imports lazily in dev by default, and every
code-split route is one. The first visit then sends the component library through an HMR
update it can't accept, and the page reloads mid-e2e. `dev.lazyCompilation` is off.

## impeccable (design)

Source: [pbakaus/impeccable](https://github.com/pbakaus/impeccable), Apache-2.0. The
steps are written for skill v4.11.1 (tag `skill-v4.11.1`, commit `2fc5e14`). It replaced
the design skill agent-kit used through v0.2.

- **What it is:** a design skill of many commands. The ones agent-kit uses: `init`
  writes `PRODUCT.md` (users, purpose, constraints); `shape` plans a screen before code
  and, for a new look, runs a direction round (a visual world, then a concept) into a
  brief; a build request then makes it, and at the finish its documenter writes
  `DESIGN.md` from the built result; `audit` scores accessibility, performance,
  theming, responsive behaviour and anti-patterns; `critique` scores Nielsen's
  heuristics, with a design-specificity verdict. Both rank findings P0–P3. Its
  deterministic detector (`impeccable detect`) runs inside `critique`, and on its own.
- **Where it plugs in:** it reads and writes `PRODUCT.md` and `DESIGN.md` at its
  project root, plus a few shared files under `.impeccable/`. In a scaffolded project
  `impeccable context` finds one UI app, `apps/web`, and from the repo root stops to ask
  which app to use; run from `apps/web`, that's its root. It doesn't look in `.agent/`, so `.agent/DESIGN.md` stays agent-kit's own: the tokens' rules, the
  review gate and the design ticket's steps. The template ships no `DESIGN.md` for it, but
  it reads the neutral starter styles as an incumbent look, so the design ticket tells
  it the look is a replacement world.
- **Modes:** it picks ambition from the surface. App screens are Operate: restraint and
  precision over expression, and always built code-first (no image comp).
- **No one to ask:** `init`, `shape` and the build ask questions. Its rules let it infer
  from the brief when the user says to proceed, labelling what it inferred, so the
  ticket points it at `.agent/BRIEF.md` and `.agent/GOAL.md` and has the agent proceed.
- **Network:** the skill's engine is a binary that ships with it or downloads once into
  `~/.impeccable/bin/`. A new look fetches visual directions from the impeccable.style
  catalog, and sends an anonymous record of which were shown and picked unless
  telemetry is off (`npx impeccable telemetry off`, `DO_NOT_TRACK=1`, or
  `"telemetry": false` in `.impeccable/config.json`). It never sends the project's
  files or `PRODUCT.md`.
- **Install:** a skill of the environment, not of agent-kit (the README says how). Its
  optional edit-time hook writes into Claude Code's settings and runs outside the
  model's approvals, so it isn't used.
- **Not run yet:** a full design ticket on a scaffolded project with impeccable. The
  steps were written from its docs; the first real run should confirm them.

### Trial run with the earlier design skill (2026-11-27)

A scaffolded "Stock Ledger" project got its look with the skill agent-kit used before
impeccable. What it changed in the
template, which still holds:

- **Primary colour:** an accent is a signal colour, but some looks have an ink-filled
  primary button. Components paint primary actions with a `--color-primary` role,
  which defaults to the accent.
- **`WEB_PORT`:** `init.sh` exported it but Turborepo drops shell env, so the web
  server ignored it. Rsbuild now reads it from `.env`.
- **Icons:** a linter can't see `aria-hidden` spread from an object, so the icons set it
  inline.

## Running on homenix, and the CLI

agent-kit is used as one skill, `SKILL.md` at the repo root, which homenix installs in
`~/.claude/skills` for every Claude Code session there. It holds only instructions.

The kit itself is a CLI run with `pnpm dlx github:irfancoder/agent-kit#semver:^0`. It's
TypeScript, bundled
by esbuild into a committed `dist/agent-kit.mjs`, so `pnpm dlx` needs no build step. It
has no runtime dependencies: its questions (lists, checkboxes, text) are its own, on
`node:readline`'s keypress events, and colour and spinners only show on a terminal. Releases are git tags.

- **Public repo:** pnpm resolves `github:` packages with `git ls-remote` over HTTPS and
  never asks for credentials. While the repo was private that failed with
  `ERR_PNPM_GIT_RESOLVE_FAILED … could not read Username` unless git used gh's login
  (`gh auth setup-git`). Public, it needs no login.
- **Dotfiles:** packing drops `.gitignore` files, so the template stores it as
  `_gitignore` and the CLI renames it. Every other template dotfile (`.agent/`, `.claude/`,
  `.env.example`, `.e2e/cache/`) packs fine: a `pnpm pack` listing matched every tracked
  template file, and `pnpm test` checks the generated `.gitignore`.
- **Executable bits:** the CLI marks the project's `.sh` files executable after copying.
- **No temp files:** the skill pipes the brief to `--brief-file -`, and pnpm manages its
  own download cache.

## lefthook

Docs: [lefthook](https://lefthook.dev/).

- `pre-push` is configured like `pre-commit`; `pnpm exec lefthook run pre-push` runs it by hand, and `--all-files` applies to file-filtered commands. Hooks are installed by the root `prepare` script (`lefthook install`) on `pnpm install`.
- pnpm 12 blocks install scripts unless listed in `allowBuilds`; lefthook's postinstall isn't needed since `prepare` installs the hooks.

## pnpm 12

- `allowBuilds` replaces `onlyBuiltDependencies`.
- `minimumReleaseAge` is on by default (24 hours) and also checks the lockfile before `pnpm exec`.
