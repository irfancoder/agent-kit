// Builds the CLI (and checks the committed dist/ matches), scaffolds every variant with
// it into a temp folder (its first commit runs pre-commit), runs pre-push in each, and
// checks that no placeholder is left. Exits non-zero on any failure.
//
//   pnpm test                          all variants
//   pnpm test node-postgres            one variant[:db][+ui]: hono-cloudflare:d1 picks a
//                                      database, node-postgres+ui-sdk a component library
//   pnpm test adopt                    only agent-kit adopt, on a made-up existing repo
//   KEEP=1 pnpm test                   keep the projects to look at
//
// Needs the e2e browser (pnpm --dir <project>/packages/e2e exec e2e-web install
// chromium). The Postgres variants use homenix's shared server (postgres://dev:dev@
// 127.0.0.1:5432), or the one in DATABASE_URL; its role needs CREATEDB.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { parseEnv } from 'node:util';
import { UIS } from '../src/options.ts';
import { E2E_CACHE, KIT_DIR, output } from '../src/util.ts';

const variants = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ['adopt', 'node-postgres', 'node-sqlite', 'hono-cloudflare:hyperdrive+ui-sdk', 'hono-cloudflare:d1'];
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

/** agent-kit adopt on an existing repo: lefthook, its own AGENTS.md, a .env.example. */
function selftestAdopt(): void {
  const dir = join(work, 'existing-app');
  const log = join(work, 'adopt.log');
  const files: Record<string, string> = {
    'package.json': '{ "name": "existing-app", "scripts": { "dev": "node server.js" } }\n',
    '.env.example': 'PORT=4000\nADMIN_PORT=4100\nAPI_URL=http://127.0.0.1:4000/api\nDATABASE_URL=postgres://dev:dev@127.0.0.1:5432/existing\n',
    'lefthook.yml': 'pre-commit:\n  commands:\n    lint:\n      run: echo lint\n',
    'AGENTS.md': '# Existing App\n\nThe rules we already had.\n',
  };
  mkdirSync(dir);
  for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
  const adopt = () => sh('node', [join(KIT_DIR, 'dist/agent-kit.mjs'), 'adopt', dir], dir, log);
  if (!sh('git', ['init', '-q', '-b', 'main'], dir, log) || !sh('git', ['add', '-A'], dir, log) || !sh('git', ['commit', '-q', '-m', 'app'], dir, log))
    return fail('adopt', log);
  // The first run's commit fails (a hook says no); the second carries on with what it left.
  const hooks = join(work, 'failing-hooks');
  mkdirSync(hooks);
  writeFileSync(join(hooks, 'pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  sh('git', ['config', 'core.hooksPath', hooks], dir, log);
  if (adopt()) fail('adopt:the first run should have stopped at its failing commit');
  sh('git', ['config', '--unset', 'core.hooksPath'], dir, log);
  if (!adopt()) return fail('adopt:a rerun after a failed commit', log);

  const read = (file: string) => readFileSync(join(dir, file), 'utf8');
  if (!sh('node', ['scripts/check-agent-state.ts'], dir, log)) fail('adopt:.agent/ check', log);
  if (!read('lefthook.yml').includes('run: node scripts/check-agent-state.ts')) fail("adopt:the .agent/ check isn't in lefthook's pre-commit");
  if (!read('AGENTS.md').startsWith(files['AGENTS.md']!) || !read('AGENTS.md').includes('<!-- agent-kit:begin')) fail('adopt:AGENTS.md lost its text or got no agent section');
  if (JSON.parse(read('.agent/feature_list.json'))[0]?.id !== 'F-000') fail('adopt:no F-000');
  if (!read('.agent/project.json').includes('"dev": "npm run dev"')) fail("adopt:project.json didn't pick up the dev script");
  const left = leftovers(dir);
  if (left.length) fail(`adopt:placeholders in ${left.map((p) => relative(dir, p)).join(', ')}`);

  // A second run adds nothing.
  const head = () => output('git', ['-C', dir, 'rev-parse', 'HEAD']);
  const before = head();
  if (!adopt() || head() !== before) fail('adopt:a second run changed the repo', log);

  // A worktree gets its own ports, local URLs and database, from whatever .env.example declares.
  const tree = join(work, 'existing-app-wt', 'feat-F-001');
  if (!sh('git', ['worktree', 'add', '-q', '-b', 'feat/F-001', tree], dir, log) || !sh('node', ['scripts/env.ts'], dir, log) || !sh('node', ['scripts/env.ts'], tree, log))
    return fail('adopt:worktree', log);
  const [mainEnv, treeEnv] = [dir, tree].map((d) => parseEnv(readFileSync(join(d, '.env'), 'utf8')));
  for (const key of ['PORT', 'ADMIN_PORT', 'API_URL', 'DATABASE_URL'])
    if (mainEnv[key] === treeEnv[key]) fail(`adopt:worktree shares ${key} with the main checkout`);
  if (treeEnv.API_URL !== `http://127.0.0.1:${treeEnv.PORT}/api`) fail(`adopt:API_URL didn't follow PORT (${treeEnv.API_URL})`);
}

/** agent-kit adopt on a project an older agent-kit scaffolded: it only fills in the missing files. */
function selftestAdoptScaffolded(): void {
  const dir = join(work, 'older-project');
  const log = join(work, 'adopt-scaffolded.log');
  mkdirSync(join(dir, '.agent'), { recursive: true });
  mkdirSync(join(dir, 'scripts'));
  for (const f of ['.agent/STATUS', '.agent/feature_list.schema.json', 'scripts/check-agent-state.ts'])
    writeFileSync(join(dir, f), readFileSync(join(KIT_DIR, 'templates/agent', f)));
  const files: Record<string, string> = {
    'package.json': '{ "name": "older-project", "type": "module", "scripts": { "check:agent": "node scripts/check-agent-state.ts" } }\n',
    'AGENTS.md': '# Older Project\n\nGuide for people and agents working in this repo. Scaffolded by agent-kit.\n\n## Rules for agents\n',
    'lefthook.yml': 'pre-commit:\n  commands:\n    agent-state:\n      run: pnpm check:agent\n',
    '.agent/init.sh': '#!/usr/bin/env bash\npnpm dev\n',
    '.agent/feature_list.json': '[]\n',
  };
  for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
  if (!sh('git', ['init', '-q', '-b', 'main'], dir, log) || !sh('git', ['add', '-A'], dir, log) || !sh('git', ['commit', '-q', '-m', 'app'], dir, log) ||
    !sh('node', [join(KIT_DIR, 'dist/agent-kit.mjs'), 'adopt', dir], dir, log))
    return fail('adopt-scaffolded', log);
  for (const [file, text] of Object.entries(files))
    if (readFileSync(join(dir, file), 'utf8') !== text) fail(`adopt-scaffolded:${file} changed`);
  if (!existsSync(join(dir, 'scripts/env.ts'))) fail('adopt-scaffolded:no scripts/env.ts');
  if (existsSync(join(dir, '.agent/project.json'))) fail("adopt-scaffolded:project.json added for an init.sh that doesn't read it");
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
    if (spec === 'adopt') {
      console.log('==> adopt: an existing repo');
      selftestAdopt();
      console.log('==> adopt: a project an older agent-kit scaffolded');
      selftestAdoptScaffolded();
      continue;
    }
    // variant[:db][+ui]; no +ui tests the CLI's default library.
    const [layers, ui] = spec.split('+');
    const [variant, db] = layers.split(':');
    const name = `selftest-${variant}${db ? `-${db}` : ''}${ui ? `-${ui}` : ''}`;
    const dir = join(work, name);

    console.log(`==> ${spec}: scaffold`);
    // node-postgres also gets a brief, as an agent passes it (stdin).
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
    if (dbKey && !treeEnv[dbKey]?.endsWith(`/${name.replaceAll('-', '_')}_feat_f_001`)) fail(`${spec}:worktree database is ${treeEnv[dbKey]}`);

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
