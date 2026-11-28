// Builds the CLI (and checks the committed dist/ matches), scaffolds every variant with
// it into a temp folder (its first commit runs pre-commit), runs pre-push in each, and
// checks that no placeholder is left. Exits non-zero on any failure.
//
//   pnpm test                          all variants
//   pnpm test node-postgres            one variant[:db][+ui]: hono-cloudflare:d1 picks a
//                                      database, node-postgres+ui-sdk a component library
//   KEEP=1 pnpm test                   keep the projects to look at
//
// Needs the e2e browser (pnpm --dir <project>/packages/e2e exec e2e-web install
// chromium) and, for the Postgres variants, DATABASE_URL set to a Postgres you run
// (for example postgres://localhost/agentkit). Its role needs CREATEDB for the e2e
// database.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { parseEnv } from 'node:util';
import { UIS } from '../src/options.ts';
import { E2E_CACHE, KIT_DIR } from '../src/util.ts';

const variants = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ['node-postgres', 'node-sqlite', 'hono-cloudflare:hyperdrive+ui-sdk', 'hono-cloudflare:d1'];
// Every variant but SQLite and D1 uses Postgres.
if (!process.env.DATABASE_URL && variants.some((spec) => !/node-sqlite|:d1/.test(spec))) {
  console.log('selftest: set DATABASE_URL to a Postgres you run (see the top of test/selftest.ts)');
  process.exit(1);
}
const work = mkdtempSync(join(tmpdir(), 'agent-kit-selftest-'));
const failed: string[] = [];

// Hooks must pass with no agent: an empty Claude Code config has no login, so a step
// that isn't recorded fails instead of spending the plan's usage.
const noLogin = join(work, 'no-claude-login');
mkdirSync(noLogin);
const env: NodeJS.ProcessEnv = { ...process.env, CLAUDE_CONFIG_DIR: noLogin };
delete env.ANTHROPIC_API_KEY;

/** Runs a command, logging its output to a file. Returns whether it passed. */
function sh(cmd: string, args: string[], cwd: string, log: string, input?: string): boolean {
  const result = spawnSync(cmd, args, { cwd, env, input, encoding: 'utf8' });
  writeFileSync(log, `${result.stdout ?? ''}${result.stderr ?? ''}`);
  return result.status === 0;
}

/** sh, without blocking, so two checkouts can run their hooks at the same time. */
function shAsync(cmd: string, args: string[], cwd: string, log: string): Promise<boolean> {
  return new Promise((done) => {
    const child = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.stderr.on('data', (chunk) => (out += chunk));
    child.on('close', (code) => {
      writeFileSync(log, out);
      done(code === 0);
    });
  });
}

function fail(what: string, log?: string): void {
  console.log(`    FAIL: ${what}${log ? ` (log: ${log})` : ''}`);
  if (log) console.log(readFileSync(log, 'utf8').split('\n').slice(-30).join('\n'));
  failed.push(what);
}

/** Files and folders that still carry one of the needles (the placeholders by default), outside the e2e cache. */
function leftovers(dir: string, needles = ['kitapp', 'Kit App']): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => !/(^|\/)(node_modules|\.git)(\/|$)/.test(relative(dir, path)))
    .filter((path) => !relative(dir, path).startsWith(E2E_CACHE))
    .filter((path) => {
      if (needles.some((needle) => relative(dir, path).includes(needle))) return true;
      try {
        const text = readFileSync(path, 'utf8');
        return needles.some((needle) => text.includes(needle));
      } catch {
        return false; // a folder
      }
    });
}

try {
  console.log('==> Building the CLI');
  const buildLog = join(work, 'build.log');
  if (!sh('pnpm', ['install', '--frozen-lockfile'], KIT_DIR, buildLog) || !sh('pnpm', ['check'], KIT_DIR, buildLog))
    fail('build', buildLog);
  // pnpm dlx runs dist/ as committed, so it must match the source.
  else if (spawnSync('git', ['diff', '--quiet', 'HEAD', '--', 'dist'], { cwd: KIT_DIR }).status !== 0)
    fail("dist/ doesn't match src/; commit the rebuilt dist/");

  for (const spec of variants) {
    // variant[:db][+ui]; no +ui tests the CLI's default library.
    const [layers, ui] = spec.split('+');
    const [variant, db] = layers.split(':');
    const name = `selftest-${variant}${db ? `-${db}` : ''}${ui ? `-${ui}` : ''}`;
    const dir = join(work, name);

    console.log(`==> ${spec}: scaffold`);
    // node-postgres also gets a brief, as a bot passes it (stdin).
    const brief = variant === 'node-postgres' ? ['--brief-file', '-', '--reason', 'selftest'] : [];
    const args = [join(KIT_DIR, 'dist/agent-kit.mjs'), dir, '--name', name, '--variant', variant, ...(db ? ['--db', db] : []), ...(ui ? ['--ui', ui] : []), ...brief, '--yes'];
    const log = join(work, `${name}.log`);
    if (!sh('node', args, work, log, 'A brief, word for word.\n')) {
      fail(`${spec}:scaffold`, log);
      continue;
    }
    if (brief.length && !readFileSync(join(dir, '.agent/BRIEF.md'), 'utf8').includes('A brief, word for word.'))
      fail(`${spec}:brief`);
    if (!existsSync(join(dir, '.gitignore'))) fail(`${spec}:gitignore (from _gitignore)`);
    // Only the chosen component library may appear in the project.
    const chosen = ui ?? UIS[0];
    const packages: Record<string, string> = { 'base-ui': '@base-ui/', 'ui-sdk': '@ui-sdk/' };
    const manifests = ['apps/web/package.json', 'pnpm-workspace.yaml', 'renovate.json'].map((f) => readFileSync(join(dir, f), 'utf8'));
    if (!manifests[0].includes(packages[chosen])) fail(`${spec}:${chosen} isn't in apps/web/package.json`);
    for (const other of UIS.filter((u) => u !== chosen)) {
      const leaked = manifests.some((text) => text.includes(packages[other])) || leftovers(join(dir, 'apps/web/src'), [packages[other]]).length;
      if (leaked) fail(`${spec}:${other} leaked into a ${chosen} project`);
    }

    console.log(`==> ${spec}: leftover placeholders`);
    const left = leftovers(dir);
    if (left.length) fail(`${spec}:placeholders in ${left.map((p) => relative(dir, p)).join(', ')}`);

    // A git worktree, as Herdr makes them: its own .env, database and ports on the same server.
    console.log(`==> ${spec}: worktree`);
    const tree = join(work, `${name}-wt`, 'feat-F-001');
    const treeLog = join(work, `${name}.worktree.log`);
    if (
      !sh('git', ['worktree', 'add', '-q', '-b', 'feat/F-001', tree], dir, treeLog) ||
      !sh('pnpm', ['install', '--frozen-lockfile', '--offline'], tree, treeLog) ||
      !sh('node', ['scripts/env.ts'], tree, treeLog)
    ) {
      fail(`${spec}:worktree`, treeLog);
      continue;
    }
    const [mainEnv, treeEnv] = [dir, tree].map((d) => parseEnv(readFileSync(join(d, '.env'), 'utf8')));
    for (const key of ['PORT', 'WEB_PORT', 'API_URL'])
      if (mainEnv[key] === treeEnv[key]) fail(`${spec}:worktree shares ${key} with the main checkout`);
    const dbKey = Object.keys(mainEnv).find((key) => mainEnv[key]?.startsWith('postgres'));
    if (dbKey && !treeEnv[dbKey]?.endsWith(`/${name}_feat_f_001`)) fail(`${spec}:worktree database is ${treeEnv[dbKey]}`);

    // The scaffold's own commit already ran pre-commit, so only pre-push is left. The main
    // checkout and the worktree run it at the same time, as two sessions would.
    console.log(`==> ${spec}: pre-push, in the main checkout and the worktree at once`);
    const pushes = [dir, tree].map((cwd, i) => {
      const hookLog = join(work, `${name}.pre-push${i ? '.worktree' : ''}.log`);
      return shAsync('pnpm', ['exec', 'lefthook', 'run', 'pre-push', '--all-files'], cwd, hookLog).then((ok) => {
        if (!ok) fail(`${spec}:pre-push${i ? ' (worktree)' : ''}`, hookLog);
      });
    });
    await Promise.all(pushes);
  }
} finally {
  if (failed.length || process.env.KEEP === '1') console.log(`Kept ${work}`);
  else rmSync(work, { recursive: true, force: true });
}

if (failed.length) {
  console.log(`selftest FAILED: ${failed.join(' ')}`);
  process.exit(1);
}
console.log(`selftest passed: ${variants.join(' ')}`);
