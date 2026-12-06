#!/usr/bin/env bash
# One command from a fresh clone or worktree: write .env, install dependencies, start
# the dev servers in the background, and wait until the health URL answers.
# Idempotent: run it again and it reuses whatever is already running.
#
#   ./.agent/init.sh          starts project.json's dev
#   ./.agent/init.sh --e2e    starts project.json's e2e instead, the app the e2e tests run
#                             against (a production build on .env's ports); dev if it has none
#
# The commands come from .agent/project.json: install, dev, health (a URL that answers
# once the app is up) and, optionally, e2e and ready (what to print then). ${VAR} and
# ${VAR:-default} in them are filled in from .env.
set -euo pipefail
cd "$(dirname "$0")/.."

case "${1:-}" in
  '' | --e2e) ;;
  *) echo "usage: ./.agent/init.sh [--e2e]" >&2; exit 1 ;;
esac

# A new worktree gets its own .env: its own database on the shared server, its own ports.
node scripts/env.ts
if [ -f .env ]; then set -a; source .env; set +a; fi

[ -f .agent/project.json ] || { echo "init.sh: no .agent/project.json (how to run the app)" >&2; exit 1; }
# project.json's install, dev, e2e, health and ready, one per line, with ${VAR} and
# ${VAR:-default} filled in from the environment.
{ IFS= read -r install; IFS= read -r dev; IFS= read -r e2e; IFS= read -r health; IFS= read -r ready; } < <(node -e '
  const project = JSON.parse(require("fs").readFileSync(".agent/project.json", "utf8"));
  for (const field of ["install", "dev", "e2e", "health", "ready"])
    console.log(String(project[field] ?? "").replace(/\$\{(\w+)(?::-([^}]*))?\}/g, (_, name, fallback) => process.env[name] || fallback || ""));
')
if [ -z "$dev" ] || [ -z "$health" ]; then
  echo "init.sh: .agent/project.json needs its dev command and health URL" >&2
  exit 1
fi
# What to start, and the name of its log and pid files.
start="$dev" name=dev
if [ "${1:-}" = --e2e ] && [ -n "$e2e" ]; then start="$e2e" name=e2e; fi

[ -z "$install" ] || bash -c "$install"

mkdir -p .agent/logs
if curl -sf "$health" >/dev/null; then
  echo "App already running."
else
  nohup bash -c "$start" > ".agent/logs/$name.log" 2>&1 &
  echo $! > ".agent/logs/$name.pid"
  echo "Started the app with project.json's $name (log: .agent/logs/$name.log, stop: kill \$(cat .agent/logs/$name.pid))."
fi

for _ in $(seq 1 120); do
  if curl -sf "$health" >/dev/null; then
    echo "Ready: ${ready:-$health}"
    exit 0
  fi
  sleep 1
done
echo "init.sh: $health did not answer within 2 minutes. See .agent/logs/$name.log" >&2
exit 1
