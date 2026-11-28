// Writes this checkout's .env if it has none, so every checkout of the repo can run at
// the same time. The main checkout gets .env.example as it is. A git worktree copies the
// main checkout's .env (or .env.example), so it uses the same database server, but gets
// its own database on it (<database>_<worktree folder>) and its own free ports.
// `pnpm dev`, init.sh and the e2e runner run it; it never changes an existing .env.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { basename, dirname, join } from 'node:path';

const POSTGRES_URL = /^(\w+)=(postgres(?:ql)?:\/\/.+)$/gm;
// Postgres names are at most 63 bytes, and e2e runs add `_e2e`.
const MAX_NAME = 63 - '_e2e'.length;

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

/** `kitapp` + `feat-F-012` -> `kitapp_feat_f_012`, shortened with a hash past MAX_NAME. */
function worktreeDatabase(database: string, folder: string): string {
  const name = `${database}_${folder.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}`;
  if (name.length <= MAX_NAME) return name;
  const hash = createHash('sha256').update(name).digest('hex').slice(0, 8);
  return `${name.slice(0, MAX_NAME - hash.length - 1)}_${hash}`;
}

const root = join(import.meta.dirname, '..');
const target = join(root, '.env');
if (!existsSync(target)) {
  // The main checkout is the one whose .git folder is the repo's common git dir.
  const [top = '', common = ''] = git(root, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir').split('\n');
  const main = dirname(common);
  let env: string;
  if (!top || top === main) {
    env = readFileSync(join(root, '.env.example'), 'utf8');
  } else {
    env = readFileSync(existsSync(join(main, '.env')) ? join(main, '.env') : join(root, '.env.example'), 'utf8');
    env = env.replace(POSTGRES_URL, (_, key: string, value: string) => {
      const url = new URL(value);
      url.pathname = `/${worktreeDatabase(decodeURIComponent(url.pathname.slice(1)), basename(top))}`;
      return `${key}=${url.href}`;
    });
    const [port, webPort] = await freePorts(2);
    env = env
      .replace(/^PORT=.*$/m, `PORT=${port}`)
      .replace(/^WEB_PORT=.*$/m, `WEB_PORT=${webPort}`)
      .replace(/^API_URL=(.*)$/m, (_, value: string) => {
        const url = new URL(value);
        url.port = String(port);
        return `API_URL=${url.origin}`;
      });
  }
  try {
    writeFileSync(target, env, { flag: 'wx' });
    console.error(`env: wrote ${target}`);
  } catch (error) {
    // Another run (init.sh and a hook at once) wrote it first.
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
}
