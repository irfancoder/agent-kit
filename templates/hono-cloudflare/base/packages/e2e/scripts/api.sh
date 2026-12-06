# Sourced by serve.sh, which runs these in apps/api with .env loaded: how the e2e app's
# api starts, with the dev script's steps. Check .env, then create the Postgres database
# if it's missing (Hyperdrive) or apply the D1 migrations to the local state wrangler
# dev keeps in apps/api/.wrangler.
setup_api() {
  node scripts/check-env.ts
  if [[ -f scripts/pg-db.ts ]]; then node scripts/pg-db.ts; else node scripts/db-setup.ts; fi
}
# wrangler dev: the only local Workers runtime. exec, so stopping serve.sh's child stops it.
start_api() {
  export WRANGLER_SEND_METRICS=false
  exec node_modules/.bin/wrangler dev --env-file ../../.env --ip 127.0.0.1 --port "$PORT" --log-level warn >&2
}
