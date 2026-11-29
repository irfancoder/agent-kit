#!/usr/bin/env bash
# One command from a fresh clone or worktree: write .env, install dependencies, start
# the dev servers in the background, and wait until the health URL answers.
# Idempotent: run it again and it reuses whatever is already running.
#
# The commands come from .agent/project.json: install, dev, health (a URL that answers
# once the app is up) and, optionally, ready (what to print then). ${VAR} and
# ${VAR:-default} in them are filled in from .env.
set -euo pipefail
cd "$(dirname "$0")/.."

# A new worktree gets its own .env: its own database on the shared server, its own ports.
node scripts/env.ts
if [ -f .env ]; then set -a; source .env; set +a; fi

[ -f .agent/project.json ] || { echo "init.sh: no .agent/project.json (how to run the app)" >&2; exit 1; }
# project.json's install, dev, health and ready, one per line, with ${VAR} and
# ${VAR:-default} filled in from the environment.
{ IFS= read -r install; IFS= read -r dev; IFS= read -r health; IFS= read -r ready; } < <(node -e '
  const project = JSON.parse(require("fs").readFileSync(".agent/project.json", "utf8"));
  for (const field of ["install", "dev", "health", "ready"])
    console.log(String(project[field] ?? "").replace(/\$\{(\w+)(?::-([^}]*))?\}/g, (_, name, fallback) => process.env[name] || fallback || ""));
')
if [ -z "$dev" ] || [ -z "$health" ]; then
  echo "init.sh: .agent/project.json needs its dev command and health URL" >&2
  exit 1
fi

[ -z "$install" ] || bash -c "$install"

mkdir -p .agent/logs
if curl -sf "$health" >/dev/null; then
  echo "Dev servers already running."
else
  nohup bash -c "$dev" > .agent/logs/dev.log 2>&1 &
  echo $! > .agent/logs/dev.pid
  echo "Started dev servers (log: .agent/logs/dev.log, stop: kill \$(cat .agent/logs/dev.pid))."
fi

for _ in $(seq 1 120); do
  if curl -sf "$health" >/dev/null; then
    echo "Ready: ${ready:-$health}"
    exit 0
  fi
  sleep 1
done
echo "init.sh: $health did not answer within 2 minutes. See .agent/logs/dev.log" >&2
exit 1
