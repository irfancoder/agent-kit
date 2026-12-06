#!/usr/bin/env bash
# The app as it ships, for the e2e tests: builds the web app once and serves the build
# (rsbuild preview, which forwards /api to the api like the dev server), with the api on
# this checkout's own database, all on .env's ports. How the api starts is the stack's
# (api.sh, next to this file). Playwright starts it (webServer in playwright.config.ts)
# when nothing answers there, and stops it when the run ends; init.sh --e2e starts it in
# the background. It runs in the foreground until stopped; the trap stops both servers.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"

# This checkout's .env (scripts/env.ts writes it in a new worktree).
node scripts/env.ts
set -a; source .env; set +a
export LOG_LEVEL=warn
API="http://127.0.0.1:$PORT"
WEB="http://127.0.0.1:$WEB_PORT"

PIDS=()
stop() { kill "${PIDS[@]}" 2>/dev/null || true; }
trap stop EXIT
trap 'stop; exit 143' INT TERM

# wait_for <url> <pid> <what>: until the URL answers, or the process exits.
wait_for() {
  for _ in $(seq 1 120); do
    curl -sf "$1" >/dev/null && return
    kill -0 "$2" 2>/dev/null || { echo "serve.sh: $3 exited during startup" >&2; exit 1; }
    sleep 0.5
  done
  echo "serve.sh: $1 didn't answer within a minute" >&2
  exit 1
}

# The web server first, so that once the api answers the whole app does (init.sh waits
# on the api's health URL).
(cd apps/web && node_modules/.bin/rsbuild build) >&2
(cd apps/web && exec node_modules/.bin/rsbuild preview) &
WEB_PID=$!
PIDS+=("$WEB_PID")
wait_for "$WEB" "$WEB_PID" "the web server"

# The api, unless this checkout's is already up (pnpm dev's, say): the stack's setup
# (its database), then the api itself, both run in apps/api.
if ! curl -sf "$API/healthz" >/dev/null; then
  source packages/e2e/scripts/api.sh
  (cd apps/api && setup_api) >&2
  (cd apps/api && start_api) &
  API_PID=$!
  PIDS+=("$API_PID")
  wait_for "$API/healthz" "$API_PID" "the api"
fi
wait "$WEB_PID"
