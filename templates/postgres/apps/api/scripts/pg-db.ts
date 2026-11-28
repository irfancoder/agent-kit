// This checkout's database, on the Postgres server you provide. The first argument names
// the .env variable that holds its URL (DATABASE_URL, or Hyperdrive's local connection
// string). The URL's role needs CREATEDB.
//   node scripts/pg-db.ts <var>        creates the database if it's missing (the dev script runs it)
//   node scripts/pg-db.ts <var> --e2e  drops and recreates <database>_e2e and prints its URL
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const [key = '', mode] = process.argv.slice(2);
const dotenv = join(import.meta.dirname, '../../../.env');
if (existsSync(dotenv)) process.loadEnvFile(dotenv);
const value = process.env[key];
if (!value) {
  console.error(`pg-db: set ${key || 'the database URL'} in .env to a Postgres you provide`);
  process.exit(1);
}
const url = new URL(value);
const e2e = mode === '--e2e';
if (e2e) url.pathname = `${url.pathname}_e2e`;
const name = decodeURIComponent(url.pathname.slice(1));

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
try {
  const id = pg.escapeIdentifier(name);
  if (e2e) {
    await client.query(`DROP DATABASE IF EXISTS ${id} WITH (FORCE)`);
    await client.query(`CREATE DATABASE ${id}`);
  } else {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (!rowCount) await client.query(`CREATE DATABASE ${id}`);
  }
} finally {
  await client.end();
}
if (e2e) console.log(url.href);
