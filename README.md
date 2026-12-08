# agent-kit

IRFANCODER's project template and scaffold command. One command starts a new project in
Irfan's standard stack, with everything an agent team (Lead, Planner, Builder, Reviewer)
needs to build it on its own: the app skeleton, git hooks that check every commit and
push, e2e tests, and the `.agent/` files the team coordinates through.

agent-kit is built for **homenix**, Irfan's NixOS home server. homenix provisions the
tools below, the shared Postgres and the skills, and runs the agent teams in Herdr:
`team` (you hand the lead each ticket) and `crew` (it runs a goal to DONE on its own).
A project carries no agent tooling of its own: no scripts that drive agents, only the
code, its checks and the `.agent/` files.

Everything here is built from each open-source tool's own documentation. It doesn't use,
copy or link to any MOF code or assets.

## Contents

- [Setting it up](#setting-it-up)
- [Start a project](#start-a-project)
  - [With Claude Code: the agent-kit skill](#with-claude-code-the-agent-kit-skill)
  - [From the command line](#from-the-command-line)
  - [An existing repo: agent-kit adopt](#an-existing-repo-agent-kit-adopt)
  - [An older project: agent-kit upgrade](#an-older-project-agent-kit-upgrade)
- [Run it](#run-it)
- [A project's life with an agent team](#a-projects-life-with-an-agent-team)
- [Everyday commands](#everyday-commands)
- [Design](#design)
- [Variants](#variants)
- [What a project gets](#what-a-project-gets)
- [Troubleshooting](#troubleshooting)
- [Maintaining agent-kit](#maintaining-agent-kit)

## Setting it up

agent-kit is a CLI, run straight from this GitHub repo with `pnpm dlx`. Nothing is
installed:

```bash
pnpm --config.dlx-cache-max-age=0 dlx github:irfancoder/agent-kit#semver:^0
```

`#semver:^0` runs the newest `v0.x.x` release tag. `--config.dlx-cache-max-age=0` makes
pnpm look that tag up every time; without it, pnpm reuses the version it fetched on an
earlier run (for a day by default) and you miss new releases. Pin an exact tag
(`#v0.1.0`) for a repeatable run, or a branch to try a change before it's released.

homenix provisions everything it needs. Another machine needs:

| Tool | Version | Why |
| --- | --- | --- |
| Node.js | 24.8 or newer | Runs the CLI; the projects run TypeScript directly |
| pnpm | 12 | Fetches and runs the CLI; workspaces and the catalog in projects |
| git | any recent | pnpm fetches the CLI with it; it makes the project's first commit |
| gh | signed in (only for `--github`) | Creates the project's private repo and its first issue |
| Postgres | homenix's shared server (not for `node-sqlite` or `--db d1`) | One server for every project and worktree: `postgres://dev:dev@127.0.0.1:5432`, the `dev` role homenix provisions. Each checkout gets its own database on it, created on first use, so the role needs `CREATEDB`. Set `DATABASE_URL` to use another server; its database name is ignored |

Two skills, which homenix installs in `~/.claude/skills`:

| Skill | What |
| --- | --- |
| `agent-kit` | `SKILL.md` from this repo. It only holds instructions, and runs the CLI with `pnpm dlx`. Update it only when `SKILL.md` itself changes |
| `impeccable` | `.claude/skills/impeccable` from [pbakaus/impeccable](https://github.com/pbakaus/impeccable) (Apache-2.0). agent-kit's steps are written for **v4.11.1** (tag `skill-v4.11.1`, commit `2fc5e14`). The design ticket and every design review use it |

**On another machine,** install impeccable yourself if you want design runs there:

```bash
npx impeccable@4.11.1 install --providers=claude --global --no-hooks
```

`--no-hooks` leaves out its edit-time hook (see `FINDINGS.md`); the Reviewer's reviews
run the same checks.

## Start a project

### With Claude Code: the agent-kit skill

Ask Claude Code on homenix to start a project ("kick off a new project", or invoke the
`agent-kit` skill). It:

1. **asks for your brief**, in your own words, and keeps it word for word;
2. **proposes** a name, a title and a variant (with a one-line reason), where the
   component library (Base UI unless you ask for ui-sdk), where the project goes (default
   `~/workspace/<name>`, homenix's folder for repos) and the GitHub owner, then **waits for
   you to confirm or change them**;
3. **runs the CLI** with `--github`, passing your brief through stdin. The CLI:
   - checks the machine;
   - scaffolds the project, with your brief in `.agent/BRIEF.md` in its first commit;
   - creates the private repo `github.com/<you>/<name>` and pushes;
   - opens a `ready` issue, **Plan the project from the brief**, for the Planner;
4. **reports back** the repo and issue links, its choices and any warnings.

From there the team takes over (see
[A project's life with an agent team](#a-projects-life-with-an-agent-team)).

### From the command line

Run it in a terminal and it asks for anything you don't pass as a flag: the stack,
database and components from a list (arrow keys), the extras (a GitHub repo, the brief) as
checkboxes, then shows a recap to confirm before it creates anything:

```bash
pnpm --config.dlx-cache-max-age=0 dlx github:irfancoder/agent-kit#semver:^0 ~/workspace/kedai-stock
```

```text
agent-kit [dir] [options]

  --name <name>            Project name in kebab-case (defaults to the folder name)
  --title <title>          Display name (defaults to the name in Title Case)
  --variant <variant>      node-postgres (default), node-sqlite or hono-cloudflare
  --db <db>                hono-cloudflare only: hyperdrive (default) or d1
  --ui <library>           Headless components: base-ui (default, stable) or ui-sdk (beta)
  --brief-file <path|->    The owner's brief, word for word, for .agent/BRIEF.md ("-": stdin)
  --reason <text>          Why this variant, logged in .agent/DECISIONS.md
  --github                 Create the private GitHub repo, push, and open the Planner's issue
  --owner <owner>          GitHub owner for --github (default: the signed-in gh user)
  --check                  Check the options and the machine, then stop
  -y, --yes                Don't ask: use the defaults for anything not given
```

With `--yes`, or when nobody is at a terminal (an agent, CI), it uses the defaults instead
of asking. It:
1. checks the machine and stops before creating anything if it isn't ready (wrong Node
   or pnpm, or a taken folder or repo name);
2. copies the template, putting your name and title in place of the `kitapp` /
   `Kit App` placeholders;
3. writes `.env` with the project's `scripts/env.ts`: a database named after the project
   (`kedai_stock`) on homenix's Postgres, or on the `DATABASE_URL` server if that's set,
   writes the brief if you gave one, and installs
   dependencies;
4. makes one commit, `chore: scaffold via agent-kit <version>`, on `main`, through the
   project's own pre-commit hook, so a fresh project always starts green;
5. with `--github`: creates the private repo, pushes (through the pre-push hook), adds the
   `ready` and `needs-decision` labels, and opens the Planner's issue.

The last lines printed are `PROJECT_DIR=`, `PROJECT_REPO=` and `PROJECT_ISSUE=`.

### An existing repo: agent-kit adopt

A repo that wasn't made by agent-kit can still get an agent team. `agent-kit adopt`
adds the agent-kit layout to it, so `crew` (or `team`) can work on it:

```bash
pnpm --config.dlx-cache-max-age=0 dlx github:irfancoder/agent-kit#semver:^0 adopt ~/workspace/<repo> --pr
```

In homenix, `crew adopt <repo>` runs this for you. It never overwrites a file, and it
commits on the branch `agent-kit/adopt`, never on the default branch. It adds:

- `.agent/`: the coordination files, a stack-free `SPEC.md` and `SECURITY_CHECKLIST.md`,
  `init.sh`, and `project.json` (how to run the app; see [Run it](#run-it)).
- `scripts/env.ts` and `scripts/check-agent-state.ts`, plain Node with no dependencies.
  A new `scripts/` folder gets `{"type": "module"}`, so Node doesn't warn in a CommonJS repo.
- The agent rules in `AGENTS.md`, between `<!-- agent-kit:begin -->` markers, appended to
  the repo's own (or a new `AGENTS.md`, and `@AGENTS.md` in `CLAUDE.md`).
- The `.agent/` check in the repo's pre-commit hook: lefthook's `commands:` or husky's
  `.husky/pre-commit`.
- `.env` and `.agent/logs/` in `.gitignore`.

What it can't work out becomes the first item in `feature_list.json`, `F-000`, which the
team does before anything else: the dev command and health URL in `project.json`, a
`.env.example` with the app's ports, a pre-commit hook if the repo has none, and this
repo's layout and conventions in `AGENTS.md`. `install` and `dev` are filled in when the
lockfile and `package.json` say what they are. `--pr` pushes the branch and opens a pull
request; merge it, then `crew start`. Run it again to pick up where it stopped, including
after a commit that failed (it carries on with what's on `agent-kit/adopt`).

A project an older agent-kit scaffolded already has the agent rules, its own `init.sh`
and its `.agent/` check (`pnpm check:agent`), so it only gets the files it's missing, such
as `scripts/env.ts`.

```text
agent-kit adopt [dir] [--title <title>] [--brief-file <path|->] [--pr]
```

The last lines printed are `PROJECT_DIR=` and `PROJECT_PR=`.

### An older project: agent-kit upgrade

Up to 0.4, each feature's `passes` and `attempts` lived in `feature_list.json`, so every
review edited the file every open PR was based on. `agent-kit upgrade` brings a project
that an older agent-kit scaffolded or adopted up to this layout:

- each feature's `passes` and `attempts` move to `.agent/state/<id>.json` (only for a
  feature that has passed or has attempts; no file means neither);
- `.agent/.gitattributes` merges `PROGRESS.md` and `DECISIONS.md` line by line;
- agent-kit's own files, `scripts/check-agent-state.ts`,
  `.agent/feature_list.schema.json` and the `product-translate` skill, are replaced with
  this version's;
- `.agent/product/` gets its starting files, unless the project has one already;
- `AGENTS.md` gets a line about `.agent/state/` and one about `.agent/product/`.

Unlike `adopt`, it replaces those files. It commits on the branch `agent-kit/upgrade`;
`--pr` pushes it and opens a pull request. Merge it before the crew's next start: crew
reads review state from `.agent/state/`, and the new check refuses `passes` in the list.

```text
agent-kit upgrade [dir] [--pr]
```

## Run it

In the new project:

```bash
./.agent/init.sh
```

It writes `.env` if it's missing, installs, starts the api and the web app against the
database in `.env`, and waits until the api answers. It's safe to run again; it reuses
whatever is already running. The commands come from `.agent/project.json`: `install`,
`dev`, `health` (a URL that answers once the app is up) and `ready` (what it prints
then), with `${VAR}` and `${VAR:-default}` filled in from `.env`. An optional `seed` is
a command that fills a fresh database with demo data while the app is running, with
`.env` loaded; init.sh doesn't run it, but homenix's `crew preview` does, once, so the
owner's preview of the app isn't empty. An optional `e2e` is a command that serves the
production build on `.env`'s ports, the app the e2e tests run against;
`./.agent/init.sh --e2e` starts it instead of `dev` (or `dev`, when there's none). Then open:

- the web app: http://127.0.0.1:3000
- the api's docs: http://127.0.0.1:3001/docs (Scalar), from `/openapi.json`

To stop the dev servers: `kill $(cat .agent/logs/dev.pid)`.

`node-sqlite` keeps its database in a file (`DATABASE_PATH` in `.env`) and needs nothing
running. e2e runs use the checkout's own database, the one in `.env`. agent-kit never starts a Postgres: the
Postgres variants use the one server homenix provisions, and agent-kit owns their
databases on it. Their URL is in `.env`: `DATABASE_URL` for `node-postgres`,
`CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` for `--db hyperdrive`, where
Wrangler requires a password in the URL. `apps/api/scripts/pg-db.ts` manages them: the
dev script and the e2e `serve.sh` run it to create the database if it's missing, and
`pg-db.ts --drop` deletes it (with the `<database>_e2e` copy older e2e runs made).

Ports are set in `.env` (`WEB_PORT`, `PORT`). Change them there if 3000 or 3001 are
taken, and keep `API_URL` in step.

### In git worktrees

Several worktrees of a project can run at once, each with its own dev servers and e2e
runs (Herdr's layout, `~/.herdr/worktrees/<repo>/<branch>`, or any other). agent-kit owns
each checkout's `.env`, and tools that run agents on a project use it rather than writing
`.env` themselves. The first time a worktree runs `init.sh`, `pnpm dev` or the pre-push
hook, `scripts/env.ts` writes its `.env` from `.env.example`: the same Postgres server as
the main checkout, the worktree's own database (`<database>_<worktree folder>`, for
example `kedai_stock_feat_f_012`), and free ports for every port it declares (`PORT`,
`WEB_PORT`, or any `<NAME>_PORT`). A local URL on one of those ports, such as `API_URL`,
follows it. A repo without `.env.example` gets no `.env`.

```text
node scripts/env.ts [--force] [--port <n>] [--web-port <n>] [--database <name>] [--server <postgres URL>]
```

`--force` rewrites an existing `.env` (after `.env.example` changes); the other flags
replace the choices it would make. Database names are always lowercase letters, digits
and underscores. SQLite and D1 keep their data inside the worktree already. A worktree's
databases stay on the server when you remove the worktree: run
`node apps/api/scripts/pg-db.ts --drop` in it first.

The e2e tests drive a real browser. Install it once per machine:

```bash
pnpm --dir packages/e2e exec playwright install --only-shell chromium
```

## A project's life with an agent team

The scaffold gives the team a skeleton; the agents fill it in. On homenix that's `crew`
or `team`, which bring their own tooling (status, pausing, role checks); the project
only holds the files they work through. `AGENTS.md` in the project holds the full rules.
In short:

1. **Brief.** The Lead pastes your brief, word for word, into `.agent/BRIEF.md`.
2. **Plan.** The Planner writes `.agent/GOAL.md` (then frozen), `.agent/SPEC.md` and
   `.agent/feature_list.json`: one entry per feature, each with user-level test steps,
   and the product features (`product`) it adds or changes.
   `pnpm check:agent` (also run by the pre-commit hook) validates the list against its
   schema.
3. **Design first.** The Planner's first ticket gives the app its look with the
   impeccable skill (see [Design](#design)). Every UI ticket after it follows the locked
   `apps/web/DESIGN.md`.
4. **Build.** The Builder works on one feature per short-lived branch (`feat/F-012`) and
   opens a PR. A change to the api starts in `packages/contracts`, and each feature gets an
   e2e test. The same PR updates the product layer (below) for what it changed.
5. **Review.** The Reviewer checks the PR against the feature's steps,
   the design review in `.agent/DESIGN.md` and
   `.agent/SECURITY_CHECKLIST.md`. Only the Reviewer writes a feature's review state,
   `passes` and `attempts`, in its own file, `.agent/state/<id>.json`.
6. **Track.** Each run appends one line to `.agent/PROGRESS.md`, and decisions go in
   `.agent/DECISIONS.md`. The Lead sets `.agent/STATUS` (`RUNNING`, `DONE` or `BLOCKED`).
   Every PR appends to those two logs, so `.agent/.gitattributes` merges them line by
   line (`merge=union`): a local rebase keeps both sides' lines instead of stopping on a
   conflict. GitHub's own merge ignores it, so a PR that conflicts there is rebased locally.

**The product layer.** `.agent/product/` says what the app does now, in plain language: a
file per feature (what users see and can do, its rules and limits), who uses it
(`roles.yaml`) and the business's terms (`glossary.yaml`). It's for anyone who needs the
product without the code: you, a client, or a PM agent writing tickets. The
`product-translate` skill, which every project carries in `.claude/skills/`, holds its
format and rules, and its modes: bootstrap an existing app, update it in a PR, check it
for drift, record an answered question, and consult it (for a PM agent: answer and write
tickets from it, and read code only as a last resort). A new project's starts empty and
grows a feature at a time; for an adopted app, the Lead bootstraps it with you at kickoff.

The hooks are the guard rails, and nobody skips them (`--no-verify` is against the rules):

- **pre-commit:** format, lint, `.agent/` check, type check, unit tests.
- **pre-push:** the `@smoke` e2e tests (`pnpm e2e:smoke`), a few fast checks of the core
  journeys, then the e2e tests the branch changed or touched (Playwright's
  `--only-changed`, in `packages/e2e/scripts/pre-push.ts`). The Reviewer runs the whole suite (`pnpm e2e`)
  before merging.
- A commit or push that only changes `.agent/` (review state, plans, logs) skips the type
  check, the unit tests and the e2e tests.

Agents never deploy: no variant has deploy scripts or real credentials.

## Everyday commands

Run these in the project:

| Command | Does |
| --- | --- |
| `pnpm dev` | Web on :3000 and api on :3001 (`init.sh` runs this for you) |
| `pnpm test` | Unit tests (Rstest) |
| `pnpm typecheck` / `pnpm lint` / `pnpm format` | Types, Oxlint, oxfmt (writes) |
| `pnpm e2e` | All e2e tests (Playwright), on 4 workers in parallel (`PW_WORKERS` changes it). Uses the app already running on `.env`'s ports, or builds the web app and starts it with the api (`packages/e2e/scripts/serve.sh`), then stops it |
| `pnpm e2e:smoke` | Only the `@smoke` tests, which pre-push runs (then the branch's changed e2e tests) |
| `pnpm build` | Production build |
| `pnpm exec lefthook run pre-commit --all-files` | Run a hook by hand |

Adding things:

- **A screen:** a file in `apps/web/src/routes/` (TanStack Router, file-based; the dev
  server updates the route tree). Feature code goes in `apps/web/src/features/<feature>/`.
- **A component:** pages import from `@/components/ui/*`, wrappers around the project's
  headless library. `.agent/COMPONENTS.md` says where that library's docs are and how to
  add a wrapper. Style with Tailwind utilities on the token names (`bg-paper`,
  `text-muted`, `rounded-card`). Shared pieces (`Card`, `EmptyState`) are in
  `apps/web/src/components`.
- **Text:** add the key to `apps/web/src/i18n/en.ts` and `ms.ts`, then use `t('key')`.
- **An api route:** add it to `packages/contracts/src/routes.ts` (Valibot schemas), then
  register it in the api with `defineRoute`. Requests and responses are validated against
  the contract, and `/openapi.json` picks the route up.
- **A table:** add a migration file in the api's `migrations` folder and list it in the
  migrations map. Migrations run on boot.
- **An env var:** add it to the api's env schema (`apps/api/src/env.ts`) and to
  `.env.example`. The api refuses to start on a missing or bad value.
- **A dependency:** pin it once in the `catalog:` of `pnpm-workspace.yaml` and use
  `"catalog:"` in the package. Renovate keeps the catalog up to date.

## Design

A new project looks neutral on purpose: greys, system fonts, plain controls. Each
project gets its own look once, in the design ticket the Planner opens first. Its steps
are in the project's `.agent/DESIGN.md` ("Setting the look"), and they use
[impeccable](https://github.com/pbakaus/impeccable):

1. `/impeccable init` writes `apps/web/PRODUCT.md` from `.agent/BRIEF.md` and `.agent/GOAL.md`;
2. `/impeccable shape` plans the main screen: a visual world and a concept, as a brief;
3. impeccable builds it, writing the values into `apps/web/src/styles/tokens.css`, and
   records the system it built in `apps/web/DESIGN.md`;
4. `/impeccable audit` and `/impeccable critique` check the result in light and dark.

From then on, every UI ticket follows `apps/web/DESIGN.md`, and the Reviewer reviews
each one with `audit` and `critique` against the bar in `.agent/DESIGN.md`.

How it fits together:

- `tokens.css` holds every colour, font, size, radius and shadow, in Tailwind v4's
  `@theme` layout. Each colour is written once as `light-dark(<light>, <dark>)`.
- The tokens are Tailwind utilities (`bg-paper`, `text-ink`, `rounded-card`). Tailwind's
  own palette is switched off, so raw colours like `bg-zinc-100` don't exist.
- The components read the same tokens (through Tailwind, or ui-sdk's `--ui-*` variables),
  so a new look is a new `tokens.css`; components and pages don't change.
- Light and dark follow the OS. The Dark mode toggle in the header pins one, and the
  choice is saved.

impeccable isn't part of agent-kit or of any project: it's a skill of the environment,
which homenix installs (pinned) in `~/.claude/skills`. Its commands and the records it
writes change between versions, so move homenix to a newer impeccable on purpose, as you
would bump a dependency. Try a design run on a scratch project first, then update the
version above and homenix's pin together.

## Variants

| | `node-postgres` (default) | `node-sqlite` | `hono-cloudflare --db hyperdrive` | `hono-cloudflare --db d1` |
| --- | --- | --- | --- | --- |
| Pick it for | A Node server you host yourself | A Node server with no database to run: one file on disk | Cloudflare Workers with Postgres | Cloudflare Workers with SQLite |
| API | Fastify 5, Pino | same | Hono on Workers (`wrangler dev`) | same |
| Database | Postgres (homenix's shared server), Kysely, migrations on boot | SQLite through Node's built-in `node:sqlite` (no dependency), Kysely, migrations on boot. The file is `DATABASE_PATH` (`apps/api/data/<name>.sqlite`) | Postgres through Hyperdrive, same Kysely migrations, run on the first request | D1, kysely-d1, SQL migrations applied before `wrangler dev` |

Everything else is the same in all four: the web app, `packages/contracts`, the error
shape, `GET /healthz`, `/openapi.json` with Scalar at `/docs`, the e2e tests, the hooks and
`.agent/`.

### Component library

The web app's components are headless: a library handles behaviour, focus and ARIA, and
the project styles them with Tailwind on its tokens. Pages import small wrappers from
`@/components/ui/*`, so they read the same whichever library is underneath.

| `--ui` | Library | Styled by |
| --- | --- | --- |
| `base-ui` (default) | [Base UI](https://base-ui.com) `@base-ui/react`, stable | Tailwind classes in the wrappers |
| `ui-sdk` | [ui-sdk](https://ui-sdk.dev) `@ui-sdk/react`, in beta and changing quickly | ui-sdk's `web.css`, through `--ui-*` variables that point at the tokens |

Each project's `.agent/COMPONENTS.md` says which one it has, where its docs are, and how
to add a component.

## What a project gets

- **Workspace:** a pnpm workspace with catalogs (every third-party version pinned once),
  Turborepo and Renovate.
- **`apps/web`:**
  - React 19, Rsbuild, TanStack Router and Query, ky;
  - headless components styled with Tailwind v4, from your choice of library (below);
  - typed `t()` in English and Bahasa Melayu.
- **`apps/api`:** the variant's api, validated against `packages/contracts` (Valibot),
  which also generates the OpenAPI document.
- **`packages/e2e`:** Playwright e2e tests, run in parallel against the checkout's
  running app, or a production build they start on its ports; the `@smoke` ones, and the ones the branch changed, run on every push that changes code.
- **Checks:** Oxlint, oxfmt, Rstest and lefthook.
- **Guides for agents:** `AGENTS.md`, the `.agent/` coordination files, `.agent/DESIGN.md`
  (the design review and the design ticket's steps, with impeccable) and
  `.agent/SECURITY_CHECKLIST.md`.

## Troubleshooting

- **`init.sh` says `project.json` needs its dev command and health URL:** fill them in
  (an adopted repo leaves them to `F-000`).
- **`init.sh` says the api didn't answer:** read `.agent/logs/dev.log`. The usual causes
  are a port already in use (change it in `.env`) or a database URL in `.env` that
  doesn't reach a running Postgres.
- **dev or e2e fails with `permission denied to create database`:** the role in the
  database URL needs `CREATEDB`: each checkout's database is created on first use.
- **pnpm refuses a version as too new:** pnpm 12 won't install anything published in the
  last 24 hours. Pin the release before it in the catalog.
- **e2e fails with `Executable doesn't exist`:** install the browser for this project's
  Playwright version: `pnpm --dir packages/e2e exec playwright install --only-shell chromium`.
- **e2e fails with `Host system is missing dependencies` on NixOS:** Playwright's check
  can't see nix-ld's libraries. homenix sets `PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1`;
  elsewhere, set it once nix-ld provides Chromium's libraries.

## Maintaining agent-kit

The kit itself:

| Path | |
| --- | --- |
| `src/`, `dist/agent-kit.mjs` | The CLI's TypeScript source, and its bundle. `dist/` is committed: `pnpm dlx` runs it without a build step |
| `package.json` | The CLI's name, `bin`, version (stamped into each scaffold commit) and the files it ships (`dist`, `templates`) |
| `templates/shared/` | Files every variant gets. `_gitignore` becomes `.gitignore`, since packing drops `.gitignore` files |
| `templates/node/base/` and `db-*/` | The Fastify api and how the e2e app starts it (`packages/e2e/scripts/api.sh`), plus the files for each database (`node-postgres`, `node-sqlite`) |
| `templates/hono-cloudflare/base/` and `db-*/` | The Hono api and how the e2e app starts it (`packages/e2e/scripts/api.sh`), plus the files for each database |
| `templates/postgres/` | Files every Postgres variant shares (`pg-db.ts`, which creates each checkout's database) |
| `templates/ui/base-ui/`, `templates/ui/ui-sdk/` | Each component library's `ui.json` (its packages, catalog versions and Renovate rule, merged in by the CLI), `global.css`, `components/ui` wrappers and `.agent/COMPONENTS.md` |
| `SKILL.md` | The agent-kit skill: asks for the brief and choices, then runs the CLI |
| `test/selftest.ts` | `pnpm test`: builds the CLI and scaffolds every variant with it |
| `FINDINGS.md` | Research behind the tool choices |

Working on it:

```bash
pnpm install
pnpm dev -- /tmp/try-it      # run the CLI from source
pnpm check                   # type checks, and bundle to dist/agent-kit.mjs (commit it)
pnpm test                    # the selftest (below)
```

To change the template or the CLI:

1. Edit files under `templates/` or `src/`. Templates must stay valid as they are: the
   `kitapp` placeholder is a real package name, so don't use `__NAME__`-style tokens.
2. Run `pnpm test`, or `pnpm test node-postgres` for one variant, on homenix or with
   `DATABASE_URL` set to a Postgres you run (not needed for `node-sqlite` or
   `hono-cloudflare:d1` alone). It builds the CLI
   (and fails if the committed `dist/` is out of date), scaffolds each variant, runs
   the hooks, then the whole e2e suite three times over on 4 workers against the app
   `init.sh --e2e` starts, and fails on any leftover placeholder. It must
   pass before an update is merged. `KEEP=1 pnpm test` keeps the scaffolded projects so
   you can look at them.
3. Commit `dist/` with the change.

Releasing:

1. Bump `version` in `package.json` and run `pnpm check`.
2. Commit, including `dist/`.
3. Tag and push: `git tag v0.2.0 && git push --tags`. `#semver:^0` picks it up straight
   away.

Use a major bump when the generated layout changes in a way that breaks existing
projects, or the CLI's flags change in a way that breaks the skill.

Projects don't update themselves from agent-kit. A fix that existing projects need is
applied to them by hand or through an agent ticket.
