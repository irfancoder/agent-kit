// Writes this checkout's .env from .env.example, so every checkout of the repo can run
// at the same time on one Postgres server. agent-kit owns this: a tool that runs
// agents on the project (crew, team) passes its choices as flags instead of writing
// .env itself.
//
//   node scripts/env.ts                  write .env if it's missing (pnpm dev, init.sh and
//                                        the e2e runner run this)
//   node scripts/env.ts --force          rewrite it after a change to .env.example, keeping
//                                        its current values unless a flag changes them
//   --port <n> --web-port <n>            the api's and the web app's ports
//   --database <name>                    this checkout's database name
//   --server <postgres URL>              the Postgres server (its database name is ignored)
//
// The main checkout keeps .env.example's ports and database (the project's name). A git
// worktree gets free ports and its own database, <database>_<worktree folder>. Either
// way, the Postgres server is --server, or the main checkout's (its .env, or
// .env.example, which points at homenix's shared server). Database names are lowercase
// letters, digits and underscores.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { basename, dirname, join } from 'node:path';
import { parseArgs, parseEnv } from 'node:util';

const POSTGRES_URL = /^(\w+)=(postgres(?:ql)?:\/\/.+)$/gm;
// Postgres names are at most 63 bytes, and e2e runs add `_e2e`.
const MAX_NAME = 63 - '_e2e'.length;

const { values: flags } = parseArgs({
  options: {
    force: { type: 'boolean' },
    port: { type: 'string' },
    'web-port': { type: 'string' },
    database: { type: 'string' },
    server: { type: 'string' },
  },
});
for (const flag of ['port', 'web-port'] as const) {
  const value = flags[flag];
  if (value !== undefined && !(/^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 65535)) {
    console.error(`env: --${flag} must be a port number, 1 to 65535 (got ${value})`);
    process.exit(1);
  }
}

function git(dir: string, ...args: string[]): string {
  try {
    return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return ''; // not a git checkout yet (the scaffold writes .env before git init)
  }
}

/** Free ports, held open together until all are picked so none repeats. */
async function freePorts(count: number): Promise<number[]> {
  const servers = await Promise.all(
    Array.from({ length: count }, () => new Promise<Server>((done) => {
      const server = createServer().listen(0, '127.0.0.1', () => done(server));
    })),
  );
  const ports = servers.map((server) => (server.address() as { port: number }).port);
  await Promise.all(servers.map((server) => new Promise((done) => server.close(done))));
  return ports;
}

/** `Kedai-Stock` -> `kedai_stock`, shortened with a hash past MAX_NAME. */
function databaseName(raw: string): string {
  const name = raw.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  if (name.length <= MAX_NAME) return name;
  const hash = createHash('sha256').update(name).digest('hex').slice(0, 8);
  return `${name.slice(0, MAX_NAME - hash.length - 1)}_${hash}`;
}

const root = join(import.meta.dirname, '..');
const target = join(root, '.env');
if (flags.force || !existsSync(target)) {
  // The main checkout is the one whose .git folder is the repo's common git dir.
  const [top = '', common = ''] = git(root, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir').split('\n');
  const main = dirname(common);
  const worktree = top !== '' && top !== main;
  const read = (file: string) => (existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {});
  const mainEnv = worktree ? read(join(main, '.env')) : {};
  // --force keeps what the current .env already says, unless a flag changes it.
  const current = read(target);

  // Ports: a flag, else the current one, else a free one in a worktree (only the ones
  // still needed), else .env.example's.
  const wanted = { PORT: flags.port ?? current.PORT, WEB_PORT: flags['web-port'] ?? current.WEB_PORT };
  const missing = worktree ? (Object.keys(wanted) as (keyof typeof wanted)[]).filter((k) => wanted[k] === undefined) : [];
  for (const [i, port] of (await freePorts(missing.length)).entries()) wanted[missing[i]!] = String(port);

  let env = readFileSync(join(root, '.env.example'), 'utf8')
    .replace(POSTGRES_URL, (_, key: string, value: string) => {
      const own = decodeURIComponent(new URL(value).pathname.slice(1));
      const was = current[key] && decodeURIComponent(new URL(current[key]).pathname.slice(1));
      const url = new URL(flags.server ?? current[key] ?? mainEnv[key] ?? value);
      url.pathname = `/${databaseName(flags.database ?? was ?? (worktree ? `${own}_${basename(top)}` : own))}`;
      return `${key}=${url.href}`;
    })
    // Every other setting keeps the current .env's value, as long as .env.example still has it.
    .replace(/^(\w+)=(.*)$/gm, (line, key: string) =>
      key in wanted || /^\w+=postgres(ql)?:\/\//.test(line) || current[key] === undefined ? line : `${key}=${current[key]}`,
    );
  for (const [key, port] of Object.entries(wanted)) {
    if (port === undefined) continue;
    env = env.replace(new RegExp(`^${key}=.*$`, 'm'), `${key}=${port}`);
  }
  if (wanted.PORT !== undefined) {
    const port = wanted.PORT;
    env = env.replace(/^API_URL=(.*)$/m, (_, value: string) => {
      const url = new URL(value);
      url.port = port;
      return `API_URL=${url.origin}`;
    });
  }

  try {
    // Without --force, never overwrite: another run (init.sh and a hook at once) may have
    // written it first.
    writeFileSync(target, env, { flag: flags.force ? 'w' : 'wx' });
    console.error(`env: wrote ${target}`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
}
