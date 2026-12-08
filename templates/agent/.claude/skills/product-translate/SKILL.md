---
name: product-translate
description: "Keep a repo's .agent/product layer (plain-language feature, role, rule and glossary files) in sync with its code, and answer product questions from it. Use for a first-time bootstrap, PR updates, drift checks, adding answered questions, and when a PM or ticket-writing agent needs to know what the product does."
---

# Product Translate

Turn what the code *does* into what the product *is*. The result is a set of plain-language files that a non-technical reader can understand, and that contain enough detail to write clear acceptance criteria from.

Describe **behaviour, not implementation**. If a detail only matters to whoever implements a change, it does not belong in the product layer.

The product layer is what the product does **now**. `.agent/GOAL.md`, `SPEC.md` and `feature_list.json` are the plan: what the team means to build. A feature in the plan names the product features it changes in its `product` list, so whoever builds it knows which files to update.

## The product layer

Everything lives in `.agent/product/` at the repo root:

```
.agent/product/
  features/<feature-id>.yaml   one file per feature
  roles.yaml                   who uses the system and what they can do
  glossary.yaml                domain terms users and the business use
```

### Feature file schema

```yaml
id: order-preview                    # kebab-case, the file's name, stable, never renamed
name: Order preview
summary: >
  One or two sentences: what the user can do and why it exists.
roles: [customer, store-manager]     # ids from roles.yaml
appears_in: [Checkout screen, Order history screen]
behaviours:                          # observable, from the user's side
  - Preview is off by default
  - The user's choice is remembered next time they open the screen
rules: []                            # business rules, limits, conditions
states: []                           # e.g. Draft -> Submitted -> Approved
depends_on: [order-submission]       # other feature ids
limitations: []                      # known limits, in user terms
# ---- maintenance fields: stripped from the reader view ----
source_refs: [apps/web/src/order/preview/**]
verified: 2026-12-08                 # the day someone last checked this file against the code
```

A feature that's taken out keeps its file, so "what happened to order preview?" has an answer:

```yaml
status: removed
removed: 2026-12-08
summary: >
  Removed: orders are always previewed now. (What it did, in one line.)
```

Keep `id`, `name`, `status`, `removed`, `summary` and the maintenance fields; drop the rest. Leave `status` out for a live feature.

### roles.yaml

```yaml
- id: store-manager
  name: Store Manager
  summary: Reviews and approves orders for their store.
```

### glossary.yaml

```yaml
- term: Backorder
  meaning: An order accepted for an item that is currently out of stock.
```

An empty file holds `[]`.

## Writing rules

These apply to every field above the maintenance fields.

1. Write from the user's side: what they see, can do, and what happens as a result.
2. Name screens and roles the way users would name them, not by component or route.
3. State business rules with their conditions intact. For example: "An order above 5,000 needs a second approver" (keep the amount and the condition).
4. Never mention: endpoints, APIs, components, hooks, functions, classes, tables, columns, queries, libraries, frameworks, file paths, environment variables, or status codes.
5. Test each line: *would a non-technical reader understand it, and would it change what they ask for or accept?* If neither, cut it.
6. If a limitation exists only because of how something is built, describe its effect ("exports over ~5,000 rows take several minutes"), not its cause.
7. Keep it short. Most feature files are under 30 lines.

## Modes

Work out which mode you are in from the request. If it's unclear, ask.

### 1. Bootstrap (first-time build)

For a repo that already has an app and an empty product layer. A new project starts empty and grows one feature at a time through PR updates.

1. List the system's user-facing areas: navigation, routes, main screens, permission checks.
2. Propose a feature list (ids + one-line summaries) and **stop for the owner's confirmation** before writing files. Getting the feature boundaries right matters more than speed. In a crew, this is the lead's, at kickoff or reopen, with the owner.
3. Write `roles.yaml` and `glossary.yaml` first, then one feature file at a time.
4. Fill `source_refs` with globs that cover each feature's code, so later changes can be mapped to it.
5. Set `verified` to today.
6. Finish with a list of anything you were unsure about, for the owner.

### 2. PR update

Whoever makes the change updates the product layer in the same PR. In a crew, that's the builder.

1. Get the diff: `git diff origin/main...HEAD --name-only`, then the full diff for the relevant files.
2. Map each changed file to features: first the plan item's `product` list (if there is one), then `source_refs`.
3. For each affected feature, read its current file and the diff, and decide: **did observable behaviour, rules, roles or limitations change?**
   - **Yes:** update only the affected lines in the feature file, and `verified`.
   - **No** (refactor, styling, tests, performance with no visible effect): change nothing except `verified`.
   - **The feature is gone:** mark it removed (above).
4. **Changed files that no feature covers:** decide whether it's a new feature (draft a new file) or a missing mapping (extend an existing `source_refs`). Leave out files no user can notice: tests, e2e, migrations with no visible effect, config, CI, lockfiles, `.agent/`, `.claude/`.
5. Commit the changes to `.agent/product/` in the same PR.
6. Add this block to the PR description (in a crew, under the `CONTRACT`):

```
### Product layer
- **Updated:** order-preview: preview toggle removed; preview now always on
- **No behaviour change:** order-submission
- **New feature drafted:** bulk-export (please check)
- **Unmapped files:** apps/web/src/lib/foo.ts (added to shared-utilities? please confirm)
```

If nothing changed: `Product layer: no behaviour change.`

### 3. Drift check

1. Pick the N features that are most out of date (default N = 5): those whose `source_refs` changed on the default branch after their `verified` date, oldest `verified` first. `git log -1 --format=%cs origin/main -- <source_refs>` gives the last change.
2. Re-read their `source_refs` at the default branch and compare with the feature file.
3. Correct anything wrong, set `verified` to today, and open one PR titled `Product layer drift check: <date>` that lists every correction.

### 4. Add an answered question

You have a question the product layer couldn't answer, together with the answer found in the code.

1. Rewrite the answer as behaviour, following the writing rules.
2. Add it to the right feature file (or `glossary.yaml` / `roles.yaml`), and set `verified` on a feature file you checked.
3. Open a PR or commit it as a proposal. Never write directly to the default branch.

### 5. Consult (for PM and ticket-writing agents)

You're helping someone decide or describe what the product should do: a question about how it works today, or a ticket for a change. Stay at the product level, so your answer is quick and the owner can act on it.

1. Read `.agent/product/` first: `roles.yaml`, `glossary.yaml`, and the feature files that match the question. Answer from them, and name the features you used.
2. **Only as a last resort**, when they don't answer it: look at the code, only as far as this one question needs (the feature's `source_refs` first). Translate what you find into behaviour before you use it, then record it (mode 4) so the next question doesn't need the code.
3. Never put implementation in a ticket: no files, endpoints, components or tables, and no plan for how to build it. The team that builds it does that. A ticket says:
   - **What changes**, in the owner's words and the product layer's terms.
   - **Acceptance criteria**: what a user sees or can do once it's done, one line each, testable.
   - **Affected features**: product feature ids (from `.agent/product/features/`), so the planner can fill in the plan item's `product` list.
   - **Out of scope**, if it's not obvious.
4. A feature marked `status: removed` is gone. Say so, and when it went.

## Self-check before finishing

Run these on every file you touched:

1. **Banned-terms scan** over everything above the maintenance fields. Case-insensitive, whole words only (so "revenue" doesn't count as `env`): `api`, `endpoint`, `component`, `hook`, `function`, `class`, `table`, `column`, `query`, `schema`, `props`, `state management`, `env`, `null`, `boolean`, `http`, `json`, plus anything that looks like a file path or extension (`.ts`, `.tsx`, `.js`, `.php`, `src/`) and any framework names used in the repo. Rewrite any hits. A business term that happens to match ("seating table", "first class") can stay. `node scripts/check-agent-state.ts` prints the hits as warnings.
2. **YAML validity:** each file parses.
3. **References resolve:** every id in `roles` and `depends_on` exists.
4. **Scope:** your product-layer edits stay inside `.agent/product/`. In bootstrap, drift check and answered-question modes, you change nothing else.

## Reader view

When asked for the reader view of the product layer, output each feature file with everything below the `# ---- maintenance fields` line removed. List removed features last, under their own heading. Add `stale: true` to any feature whose `source_refs` changed on the default branch after its `verified` date.
