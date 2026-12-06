# Sourced by serve.sh, which runs these in apps/api with .env loaded: how the e2e app's
# api starts. Postgres: the dev script's first step, which creates this checkout's
# database if it's missing; migrations run when the api starts.
setup_api() { [[ ! -f scripts/pg-db.ts ]] || node scripts/pg-db.ts; }
# exec, so stopping serve.sh's child stops the api itself.
start_api() { exec node --disable-warning=ExperimentalWarning src/server.ts; }
