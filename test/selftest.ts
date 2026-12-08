// Builds the CLI (and checks the committed dist/ matches), scaffolds every variant with
// it into a temp folder (its first commit runs pre-commit), runs pre-push in each, then
// the whole e2e suite three times over in parallel against the app init.sh --e2e
// started, and checks that no placeholder is left. Exits non-zero on any failure.
//
//   pnpm test                          all variants
//   pnpm test node-postgres            one variant[:db][+ui]: hono-cloudflare:d1 picks a
//                                      database, node-postgres+ui-sdk a component library
//   pnpm test adopt                    only agent-kit adopt and upgrade, on made-up repos
//   KEEP=1 pnpm test                   keep the projects to look at
//
// Needs the e2e browser (pnpm --dir <project>/packages/e2e exec playwright install
// --only-shell chromium). The Postgres variants use homenix's shared server (postgres://dev:dev@
// 127.0.0.1:5432), or the one in DATABASE_URL; its role needs CREATEDB.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { parseEnv } from 'node:util';
import { UIS } from '../src/options.ts';
import { KIT_DIR, output } from '../src/util.ts';

const variants = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ['adopt', 'node-postgres', 'node-sqlite', 'hono-cloudflare:hyperdrive+ui-sdk', 'hono-cloudflare:d1'];
const work = mkdtempSync(join(tmpdir(), 'agent-kit-selftest-'));
const failed: string[] = [];


/** Runs a command, logging its output to a file. Returns whether it passed. */
function sh(cmd: string, args: string[], cwd: string, log: string, input?: string): boolean {
  const result = spawnSync(cmd, args, { cwd, input, encoding: 'utf8' });
  writeFileSync(log, `${result.stdout ?? ''}${result.stderr ?? ''}`);
  return result.status === 0;
}

/** sh, without blocking, so two checkouts can run their hooks at the same time. */
function shAsync(cmd: string, args: string[], cwd: string, log: string): Promise<boolean> {
  return new Promise((done) => {
    const child = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.stderr.on('data', (chunk) => (out += chunk));
    child.on('close', (code) => {
      writeFileSync(log, out);
      done(code === 0);
    });
  });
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

/** Whether something listens on this port. */
function listening(port: string | undefined): Promise<boolean> {
  return new Promise((done) => {
    const server = createServer().once('error', () => done(true)).listen(Number(port), '127.0.0.1', () => server.close(() => done(false)));
  });
}

/** Whether nothing listens on these ports any more, within 10 seconds. */
async function stopped(...ports: (string | undefined)[]): Promise<boolean> {
  for (let i = 0; i < 20; i++) {
    if (!(await Promise.all(ports.map(listening))).includes(true)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

function fail(what: string, log?: string): void {
  console.log(`    FAIL: ${what}${log ? ` (log: ${log})` : ''}`);
  if (log) console.log(readFileSync(log, 'utf8').split('\n').slice(-30).join('\n'));
  failed.push(what);
}

/** Files and folders that still carry one of the needles (the placeholders by default). */
function leftovers(dir: string, needles = ['kitapp', 'Kit App']): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => !/(^|\/)(node_modules|\.git)(\/|$)/.test(relative(dir, path)))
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

/** A git repo of these files, in one commit. */
function initRepo(dir: string, files: Record<string, string>, log: string): boolean {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  return sh('git', ['init', '-q', '-b', 'main'], dir, log) && sh('git', ['add', '-A'], dir, log) && sh('git', ['commit', '-q', '-m', 'app'], dir, log);
}
const adoptIn = (dir: string, log: string) => sh('node', [join(KIT_DIR, 'dist/agent-kit.mjs'), 'adopt', dir], dir, log);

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
  const adopt = () => adoptIn(dir, log);
  if (!initRepo(dir, files, log)) return fail('adopt', log);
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
  if (!existsSync(join(dir, '.claude/skills/product-translate/SKILL.md')) || !existsSync(join(dir, '.agent/product/glossary.yaml')))
    fail('adopt:no product-translate skill or product layer');
  if (!read('AGENTS.md').startsWith(files['AGENTS.md']!) || !read('AGENTS.md').includes('<!-- agent-kit:begin')) fail('adopt:AGENTS.md lost its text or got no agent section');
  if (JSON.parse(read('.agent/feature_list.json'))[0]?.id !== 'F-000') fail('adopt:no F-000');
  if (!read('.agent/project.json').includes('"dev": "npm run dev"')) fail("adopt:project.json didn't pick up the dev script");
  if (JSON.parse(read('.agent/project.json')).e2e !== '') fail('adopt:project.json should leave e2e empty');
  const left = leftovers(dir);
  if (left.length) fail(`adopt:placeholders in ${left.map((p) => relative(dir, p)).join(', ')}`);

  // A second run adds nothing.
  const head = () => output('git', ['-C', dir, 'rev-parse', 'HEAD']);
  const before = head();
  if (!adopt() || head() !== before) fail('adopt:a second run changed the repo', log);

  // A fresh checkout lacks whatever the repo ignores: adopt adds it again, but logs once.
  rmSync(join(dir, '.claude/skills/product-translate'), { recursive: true });
  if (!adopt()) fail('adopt:a run that adds a missing file again', log);
  const count = (file: string, text: string) => read(file).split(text).length - 1;
  if (count('.agent/DECISIONS.md', 'adopted the agent-kit layout') !== 1 || count('.agent/PROGRESS.md', '| adopt |') !== 1)
    fail('adopt:a rerun logged the adoption twice');

  // A worktree gets its own ports, local URLs and database, from whatever .env.example declares.
  const tree = join(work, 'existing-app-wt', 'feat-F-001');
  if (!sh('git', ['worktree', 'add', '-q', '-b', 'feat/F-001', tree], dir, log) || !sh('node', ['scripts/env.ts'], dir, log) || !sh('node', ['scripts/env.ts'], tree, log))
    return fail('adopt:worktree', log);
  const [mainEnv, treeEnv] = [dir, tree].map((d) => parseEnv(readFileSync(join(d, '.env'), 'utf8')));
  for (const key of ['PORT', 'ADMIN_PORT', 'API_URL', 'DATABASE_URL'])
    if (mainEnv[key] === treeEnv[key]) fail(`adopt:worktree shares ${key} with the main checkout`);
  if (treeEnv.API_URL !== `http://127.0.0.1:${treeEnv.PORT}/api`) fail(`adopt:API_URL didn't follow PORT (${treeEnv.API_URL})`);

  // Settings added to .env.example later reach an existing .env (main checkout and
  // worktree alike), without touching what it already says or its own settings.
  appendFileSync(join(dir, '.env'), 'LOCAL_ONLY=mine\n');
  writeFileSync(join(dir, '.env.example'), `${read('.env.example')}MAILER=log\nAPP_URL=http://127.0.0.1:4000\nMAIL_PORT=4200\n`);
  writeFileSync(join(tree, '.env.example'), read('.env.example'));
  if (!sh('node', ['scripts/env.ts'], dir, log) || !sh('node', ['scripts/env.ts'], tree, log)) return fail('adopt:env.ts adding settings', log);
  const [mainAfter, treeAfter] = [dir, tree].map((d) => parseEnv(readFileSync(join(d, '.env'), 'utf8')));
  if (mainAfter.MAILER !== 'log' || mainAfter.APP_URL !== 'http://127.0.0.1:4000' || mainAfter.MAIL_PORT !== '4200')
    fail(`adopt:the main .env didn't gain .env.example's new settings (${JSON.stringify(mainAfter)})`);
  if (mainAfter.LOCAL_ONLY !== 'mine' || mainAfter.DATABASE_URL !== mainEnv.DATABASE_URL) fail("adopt:adding settings changed the main .env's own");
  if (treeAfter.PORT !== treeEnv.PORT || treeAfter.DATABASE_URL !== treeEnv.DATABASE_URL) fail("adopt:adding settings changed the worktree's ports or database");
  if (treeAfter.APP_URL !== `http://127.0.0.1:${treeEnv.PORT}` || !treeAfter.MAIL_PORT || treeAfter.MAIL_PORT === '4200')
    fail(`adopt:the worktree's new settings didn't get its own port (${treeAfter.APP_URL}, ${treeAfter.MAIL_PORT})`);
  const again = readFileSync(join(dir, '.env'), 'utf8');
  if (!sh('node', ['scripts/env.ts'], dir, log) || readFileSync(join(dir, '.env'), 'utf8') !== again) fail('adopt:a second env.ts run changed .env');
}

/** agent-kit adopt on a project an older agent-kit scaffolded: it only fills in the missing files. */
function selftestAdoptScaffolded(): void {
  const dir = join(work, 'older-project');
  const log = join(work, 'adopt-scaffolded.log');
  const files: Record<string, string> = {
    'package.json': '{ "name": "older-project", "type": "module", "scripts": { "check:agent": "node scripts/check-agent-state.ts" } }\n',
    'AGENTS.md': '# Older Project\n\nGuide for people and agents working in this repo. Scaffolded by agent-kit.\n\n## Rules for agents\n',
    'lefthook.yml': 'pre-commit:\n  commands:\n    agent-state:\n      run: pnpm check:agent\n',
    '.agent/init.sh': '#!/usr/bin/env bash\npnpm dev\n',
    '.agent/feature_list.json': '[]\n',
  };
  const kept = ['.agent/STATUS', '.agent/feature_list.schema.json', 'scripts/check-agent-state.ts'];
  const all = { ...files, ...Object.fromEntries(kept.map((f) => [f, readFileSync(join(KIT_DIR, 'templates/agent', f), 'utf8')])) };
  if (!initRepo(dir, all, log) || !adoptIn(dir, log)) return fail('adopt-scaffolded', log);
  for (const [file, text] of Object.entries(files))
    if (readFileSync(join(dir, file), 'utf8') !== text) fail(`adopt-scaffolded:${file} changed`);
  if (!existsSync(join(dir, 'scripts/env.ts'))) fail('adopt-scaffolded:no scripts/env.ts');
  if (existsSync(join(dir, '.agent/project.json'))) fail("adopt-scaffolded:project.json added for an init.sh that doesn't read it");
}

/**
 * agent-kit upgrade on a project from before .agent/state/: review state moves out of the
 * list, the check passes, a rerun changes nothing, and two PRs' log lines merge cleanly.
 */
function selftestUpgrade(): void {
  const dir = join(work, 'old-layout');
  const log = join(work, 'upgrade.log');
  const item = (id: string, passes: boolean, attempts: number) =>
    ({ id, category: 'core', description: `Feature ${id}`, steps: ['It works'], passes, attempts, depends_on: [], parallel_ok: true, priority: 1, kind: 'feature' });
  const agents = readFileSync(join(KIT_DIR, 'templates/adopt/AGENTS.section.md'), 'utf8')
    .replace(/^Each feature's review state.*\n\n/m, '')
    .replace(/^`product\/` is the product layer.*\n\n/m, '');
  const files: Record<string, string> = {
    'AGENTS.md': `# Old Layout\n\n${agents}`,
    '.agent/feature_list.json': `${JSON.stringify([item('F-001', true, 1), item('F-002', false, 2), item('F-003', false, 0)], null, 2)}\n`,
    '.agent/STATUS': 'RUNNING\n',
    '.agent/PROGRESS.md': '2026-01-01 | lead | start | first line | next', // no final newline, as a bad hand merge leaves it
    '.agent/DECISIONS.md': '- 2026-01-01 — a decision — a reason\n', // bullets, as duit's are
    'scripts/check-agent-state.ts': '// an older check\n',
    // The hooks a scaffold before 0.6.0 had.
    'lefthook.yml': 'pre-commit:\n  commands:\n    typecheck:\n      run: pnpm typecheck\n    test:\n      run: pnpm turbo run test\n\npre-push:\n  commands:\n    # The @smoke e2e tests; the reviewer runs the whole suite (pnpm e2e).\n    e2e-smoke:\n      run: pnpm e2e:smoke\n',
    'packages/e2e/package.json': '{ "name": "e2e" }\n',
    // A formatter that records the files it was given.
    'package.json': '{ "name": "old-layout", "scripts": { "format": "node -e \\"require(\'fs\').writeFileSync(\'formatted.txt\', process.argv.slice(1).sort().join(\'\\\\n\'))\\"" } }\n',
  };
  const upgrade = () => sh('node', [join(KIT_DIR, 'dist/agent-kit.mjs'), 'upgrade', dir], dir, log);
  if (!initRepo(dir, files, log)) return fail('upgrade', log);
  const read = (file: string) => readFileSync(join(dir, file), 'utf8');
  // The first run's commit fails (a hook says no); the rerun carries on without logging twice.
  sh('git', ['config', 'core.hooksPath', join(work, 'failing-hooks')], dir, log);
  if (upgrade()) fail('upgrade:the first run should have stopped at its failing commit');
  sh('git', ['config', '--unset', 'core.hooksPath'], dir, log);
  if (!upgrade()) return fail('upgrade:a rerun after a failed commit', log);
  const count = (file: string, text: string) => read(file).split(text).length - 1;
  if (count('.agent/DECISIONS.md', 'upgraded the agent-kit layout') !== 1 || count('.agent/PROGRESS.md', '| upgrade |') !== 1)
    fail('upgrade:the rerun logged the upgrade twice');
  if (!read('.agent/DECISIONS.md').trimEnd().split('\n').at(-1)!.startsWith('- ')) fail("upgrade:its decision isn't a bullet like the rest");
  if (!['.agent/feature_list.json', 'scripts/check-agent-state.ts'].every((f) => read('formatted.txt').includes(f)))
    fail("upgrade:the repo's format script didn't get the changed files", log);
  const list = JSON.parse(read('.agent/feature_list.json')) as Record<string, unknown>[];
  if (list.some((f) => 'passes' in f || 'attempts' in f)) fail('upgrade:passes or attempts left in feature_list.json');
  if (read('.agent/state/F-001.json') !== '{\n  "passes": true,\n  "attempts": 1\n}\n') fail('upgrade:F-001 state');
  if (!existsSync(join(dir, '.agent/state/F-002.json'))) fail('upgrade:no state for F-002 (2 attempts)');
  if (existsSync(join(dir, '.agent/state/F-003.json'))) fail('upgrade:a state file for F-003, which has neither');
  if (!read('.agent/PROGRESS.md').endsWith('\n')) fail("upgrade:PROGRESS.md still doesn't end with a newline");
  if (!read('AGENTS.md').includes('state/<id>.json')) fail("upgrade:AGENTS.md doesn't mention .agent/state/");
  if (!read('AGENTS.md').includes('product-translate')) fail("upgrade:AGENTS.md doesn't mention .agent/product/");
  if (!existsSync(join(dir, '.claude/skills/product-translate/SKILL.md'))) fail('upgrade:no product-translate skill');
  if (read('.agent/product/roles.yaml') !== '[]\n' || !existsSync(join(dir, '.agent/product/features'))) fail("upgrade:no product layer starting files");
  const hooks = read('lefthook.yml');
  if (hooks.split('exclude: [".agent/**"]').length !== 4 || !hooks.includes('run: node packages/e2e/scripts/pre-push.ts') || hooks.includes('e2e-smoke'))
    fail("upgrade:lefthook.yml isn't this version's hooks", log);
  if (read('packages/e2e/scripts/pre-push.ts') !== readFileSync(join(KIT_DIR, 'templates/shared/packages/e2e/scripts/pre-push.ts'), 'utf8'))
    fail('upgrade:no pre-push e2e script');
  if (!sh('node', ['scripts/check-agent-state.ts'], dir, log)) fail('upgrade:.agent/ check after the upgrade', log);
  const head = () => output('git', ['-C', dir, 'rev-parse', 'HEAD']);
  const before = head();
  if (!upgrade() || head() !== before) fail('upgrade:a second run changed the repo', log);

  // The check refuses what the new layout doesn't allow.
  const refuses = (file: string, text: string, what: string) => {
    const old = existsSync(join(dir, file)) ? read(file) : undefined;
    writeFileSync(join(dir, file), text);
    if (sh('node', ['scripts/check-agent-state.ts'], dir, log)) fail(`upgrade:the check let through ${what}`);
    if (old === undefined) rmSync(join(dir, file));
    else writeFileSync(join(dir, file), old);
  };
  refuses('.agent/state/F-009.json', '{ "passes": true, "attempts": 0 }\n', 'state for an unknown feature');
  refuses('.agent/state/F-003.json', '{ "passes": "yes", "attempts": 0 }\n', 'a state file with a bad passes');
  refuses('.agent/DECISIONS.md', '2026-01-01 — no newline', 'a log without a final newline');
  refuses('.agent/feature_list.json', `${JSON.stringify([item('F-001', true, 0)], null, 2)}\n`, 'passes back in the list');
  // touches is optional, and when it's there, a list of path prefixes (crew parallelizes on it).
  const listed = (touches: unknown) => {
    const { passes: _p, attempts: _a, ...rest } = item('F-001', true, 0);
    return `${JSON.stringify([{ ...rest, ...(touches === undefined ? {} : { touches }) }, ...JSON.parse(read('.agent/feature_list.json')).slice(1)], null, 2)}\n`;
  };
  refuses('.agent/feature_list.json', listed('apps/web'), 'touches as a string');
  refuses('.agent/feature_list.json', listed(['']), 'an empty touches prefix');
  const kept = read('.agent/feature_list.json');
  writeFileSync(join(dir, '.agent/feature_list.json'), listed(['apps/web/invoices']));
  if (!sh('node', ['scripts/check-agent-state.ts'], dir, log)) fail('upgrade:the check refused a feature with touches', log);
  writeFileSync(join(dir, '.agent/feature_list.json'), kept);

  // Two branches append to both logs; a rebase keeps both sides' lines, no conflict.
  const git = (...args: string[]) => sh('git', args, dir, log);
  const appendLine = (file: string, line: string) => writeFileSync(join(dir, file), `${read(file)}${line}\n`);
  git('switch', '-q', '-c', 'feat/a');
  appendLine('.agent/PROGRESS.md', 'a | builder | F-002 | from a | next');
  appendLine('.agent/DECISIONS.md', 'a — from a — reason');
  git('commit', '-qam', 'a');
  git('switch', '-q', '-c', 'feat/b', 'agent-kit/upgrade');
  appendLine('.agent/PROGRESS.md', 'b | builder | F-003 | from b | next');
  appendLine('.agent/DECISIONS.md', 'b — from b — reason');
  git('commit', '-qam', 'b');
  if (!git('rebase', '-q', 'feat/a')) return fail('upgrade:a rebase stopped on the logs (merge=union)', log);
  for (const file of ['.agent/PROGRESS.md', '.agent/DECISIONS.md'])
    if (!['from a', 'from b'].every((t) => read(file).includes(t))) fail(`upgrade:the rebase lost a line in ${file}`);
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
      console.log('==> upgrade: a project from before .agent/state/');
      selftestUpgrade();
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

    // The main checkout keeps .env.example's ports (3000, 3001), which another app on this
    // machine may hold, and e2e runs reuse whatever answers there: give it free ones.
    const [webPort, apiPort] = await freePorts(2);
    if (!sh('node', ['scripts/env.ts', '--force', '--web-port', String(webPort), '--port', String(apiPort)], dir, log)) {
      fail(`${spec}:env.ts --force`, log);
      continue;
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

    // The whole suite, three times over on 4 workers, so tests that aren't safe in
    // parallel show up. It runs against the production build init.sh --e2e started (as
    // crew does), which pnpm e2e reuses: had it started its own, that would have failed
    // on the ports init.sh's app holds.
    console.log(`==> ${spec}: init.sh --e2e, then the whole e2e suite in parallel, 3 times over`);
    const initLog = join(work, `${name}.init-e2e.log`);
    if (!sh('./.agent/init.sh', ['--e2e'], dir, initLog)) {
      fail(`${spec}:init.sh --e2e`, initLog);
      continue;
    }
    const e2eLog = join(work, `${name}.e2e.log`);
    if (!sh('env', ['PW_WORKERS=4', 'pnpm', 'e2e', '--repeat-each=3'], dir, e2eLog)) fail(`${spec}:e2e`, e2eLog);
    // Stopping init.sh's app stops both its servers.
    spawnSync('kill', [readFileSync(join(dir, '.agent/logs/e2e.pid'), 'utf8').trim()]);
    const env = parseEnv(readFileSync(join(dir, '.env'), 'utf8'));
    if (!(await stopped(env.WEB_PORT, env.PORT))) fail(`${spec}:init.sh --e2e's app kept running after its pid was killed`);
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
