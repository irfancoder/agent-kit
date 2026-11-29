// This checkout's database, on the Postgres server in .env (scripts/env.ts writes it):
// the URL in its one postgres:// setting, DATABASE_URL or Hyperdrive's local connection
// string. agent-kit owns the databases; tools that run agents on the project call this
// rather than creating or dropping them. The URL's role needs CREATEDB.
//   node scripts/pg-db.ts          creates the database if it's missing (the dev script runs it)
//   node scripts/pg-db.ts --e2e    drops and recreates <database>_e2e and prints its URL
//   node scripts/pg-db.ts --drop   drops the database and its _e2e copy
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import pg from 'pg';

const mode = process.argv[2];
if (mode !== undefined && mode !== '--e2e' && mode !== '--drop') {
  console.error('usage: node scripts/pg-db.ts [--e2e | --drop]');
  process.exit(1);
}
const dotenv = join(import.meta.dirname, '../../../.env');
const env = existsSync(dotenv) ? parseEnv(readFileSync(dotenv, 'utf8')) : {};
// The same test as scripts/env.ts's POSTGRES_URL, which writes this line.
const key = Object.keys(env).find((k) => /^postgres(ql)?:\/\//.test(env[k] ?? ''));
// The shell's value wins, as with process.loadEnvFile (serve.sh sources .env first).
const value = key && (process.env[key] ?? env[key]);
if (!key || !value) {
  console.error(`pg-db: no postgres:// URL in ${dotenv}; run node scripts/env.ts from the repo root`);
  process.exit(1);
}
const url = new URL(value);
const own = decodeURIComponent(url.pathname.slice(1));

// The server's maintenance database, since this checkout's may not exist yet.
const server = new URL(url);
server.pathname = '/postgres';
const client = new pg.Client({ connectionString: server.href });
try {
  await client.connect();
} catch (error) {
  console.error(`pg-db: can't reach Postgres at ${url.host}. Start it, or fix ${key} in .env.`);
  throw error;
}
const e2e = `${own}_e2e`;
const drop = (name: string) => client.query(`DROP DATABASE IF EXISTS ${pg.escapeIdentifier(name)} WITH (FORCE)`);
const create = (name: string) => client.query(`CREATE DATABASE ${pg.escapeIdentifier(name)}`);
try {
  if (mode === '--drop') {
    await drop(own);
    await drop(e2e);
  } else if (mode === '--e2e') {
    await drop(e2e);
    await create(e2e);
    url.pathname = `/${e2e}`;
    console.log(url.href);
  } else {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [own]);
    if (!rowCount) await create(own);
  }
} finally {
  await client.end();
}
