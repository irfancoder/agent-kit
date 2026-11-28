# Sourced by serve.sh: a fresh database for this e2e run, on the Postgres you provide.
DATABASE_URL="$(node apps/api/scripts/pg-db.ts DATABASE_URL --e2e)"
export DATABASE_URL
