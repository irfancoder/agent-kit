# Security checklist

Every PR is checked against this list. A "no" blocks the merge.

> Starter version for a repo adopted into the agent-kit layout. Make it specific to this repo's stack as part of F-000.

## Secrets and config

- [ ] No secrets, tokens, keys or real personal data in the diff, fixtures, test caches or logs.
- [ ] Every new setting is in `.env.example`, with no real value.

## Input and output

- [ ] Every new input (route, form, command, file) is validated before it's used.
- [ ] Errors leak no stack traces, SQL or internal paths.
- [ ] Database access uses the repo's query builder or parameters; no string-built SQL.
- [ ] User-supplied text is rendered as text, never as HTML.

## Access

- [ ] Anything that reads or changes a user's data checks who is asking, and only returns their data.
- [ ] Limits exist on list sizes and request bodies.

## Dependencies

- [ ] New dependencies are pinned, actively maintained, and were approved.

## Process

- [ ] Hooks ran: nothing used `--no-verify`, and no hook was edited to get past a failure.
- [ ] No test was deleted or weakened to make the suite pass.
