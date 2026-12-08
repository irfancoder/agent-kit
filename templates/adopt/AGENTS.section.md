<!-- agent-kit:begin (added by agent-kit adopt; keep it, the agent team relies on it) -->

## Agent team files (`.agent/`)

| File                       | Rule                                                                                                                         |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `BRIEF.md`                 | The Lead pastes the owner's brief here word for word                                                                         |
| `GOAL.md`                  | Written by the Planner, then frozen. The Lead may only add clarifications                                                    |
| `SPEC.md`                  | Written by the Planner                                                                                                       |
| `DECISIONS.md`             | Append-only: `YYYY-MM-DD — decision — reason`                                                                                |
| `feature_list.json`        | Only the Planner adds items, only the Reviewer flips `passes`. Items are never deleted or reworded. Must match `feature_list.schema.json` (`node scripts/check-agent-state.ts`) |
| `PROGRESS.md`              | Append-only, one line per run: `date \| role \| ticket \| what changed \| what's next`                                       |
| `STATUS`                   | One of `RUNNING`, `DONE`, `BLOCKED`. Only the Lead writes it                                                                 |
| `SECURITY_CHECKLIST.md`    | Every PR is checked against it                                                                                               |
| `project.json`             | How to run the app: `install`, `dev`, and `health` (a URL that answers once it's up); optional `e2e`, a command that serves the production build on `.env`'s ports for e2e runs (`init.sh --e2e`, which starts `dev` without it), and `seed`, demo data for a fresh database. `init.sh` reads it |
| `init.sh`                  | One idempotent command from a fresh clone or worktree: writes `.env`, installs, starts the app, waits for `health`          |

Each git worktree has its own `.env`, written by `node scripts/env.ts` from `.env.example`: its own ports (every `PORT` and `<NAME>_PORT`) and its own database (every `postgres://` URL). After `.env.example` changes, run `node scripts/env.ts --force`. Don't edit `.env` by hand or copy it between checkouts.

Each feature's review state, `passes` and `attempts`, is in `state/<id>.json`, which only the Reviewer writes; a feature with no file hasn't passed and has no attempts. `PROGRESS.md` and `DECISIONS.md` merge line by line (`.gitattributes`), so two PRs that both append never conflict there.

`product/` is the product layer: what the app does now, in plain language, for people who don't read code. One file per feature (`features/<id>.yaml`), plus `roles.yaml` and `glossary.yaml`; the `product-translate` skill (`.claude/skills/product-translate/`) holds the format and the writing rules. A change to what users see or can do updates it in the same PR, and a feature list item's `product` names the files it changes. For how the product behaves, read it first, and the code only when it can't answer.

The tool that runs the agents (`crew` or `team` on homenix) brings its own commands for these files. Without one, read and edit them by hand, following the rules above.

## Rules for agents

1. **Never commit or push to the default branch.** Every change goes through a short-lived branch (`feat/<id>` or `fix/<id>`) and a PR. Use Conventional Commits (`feat: …`, `fix: …`, `chore: …`).
2. **Never use `--no-verify`** on commit or push, and never disable or edit hooks to get past them. Fix the failure.
3. **A change in behaviour comes with its tests.** Never delete or weaken a test to make the suite pass.
4. **e2e tests run in parallel, on one database,** so each must be safe beside the others: give what a test creates a name unique to its worker and run, and assert only on its own records, never on a count or a whole list.
   A test that changes global state is tagged `@serial`, and runs one at a time, after the rest.
   `PW_WORKERS` sets the number of Playwright workers (default 4; crew runs scoped runs with 2).
5. **Every new setting** goes into `.env.example`.
6. **Read the `.agent/` state before working** (`STATUS`: stop if it's `DONE` or `BLOCKED`), and append a line to `PROGRESS.md` before stopping.
7. **F-000 comes first.** While it isn't passing, the repo isn't ready for the rest of the feature list.

<!-- agent-kit:end -->
