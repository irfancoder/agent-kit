import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { checkNode } from './checks.ts';
import { ensureLabels } from './github.ts';
import { readBrief, titleFromName } from './options.ts';
import { briefFile, fail, KIT_DIR, KIT_VERSION, output, run, step, today, warn } from './util.ts';

const USAGE = `agent-kit adopt [dir] [options]

Brings an existing git repo into the agent-kit layout, so an agent team (crew) can work
on it. It adds what's missing and never overwrites a file: .agent/, scripts/env.ts,
scripts/check-agent-state.ts, the agent rules in AGENTS.md, and the .agent/ check in the
repo's pre-commit hook (lefthook or husky). What it can't work out (the dev command, the
health URL, a hook to put the check in) becomes the first feature, F-000, for the team.
It commits on the branch agent-kit/adopt, never on the default branch.

  --title <title>          Display name (defaults to the folder name in Title Case)
  --brief-file <path|->    The owner's brief, word for word, for .agent/BRIEF.md ("-": stdin)
  --pr                     Push the branch and open a pull request (needs gh)
  -h, --help               Show this

[dir] defaults to the current folder. Run it again to pick up where it stopped. The last
lines printed are PROJECT_DIR= and PROJECT_PR=.`;

const BRANCH = 'agent-kit/adopt';
const CHECK = 'node scripts/check-agent-state.ts';
/** The .agent/ check, as adopt adds it or as a scaffolded project runs it (pnpm check:agent). */
const HAS_CHECK = /check-agent-state|check:agent/;
const MARKER = '<!-- agent-kit:begin';
/** The intro line of a scaffolded project's AGENTS.md (templates/shared/AGENTS.md), which has the rules already. */
const SCAFFOLDED = 'Scaffolded by agent-kit';
/** templates/agent: the agent team's files, the same ones a scaffolded project gets. */
const AGENT_LAYER = join(KIT_DIR, 'templates/agent');
/** templates/adopt: stack-free versions of templates/shared files that are tied to the stack. */
const ADOPT_LAYER = join(KIT_DIR, 'templates/adopt');

interface Adoption {
  dir: string;
  title: string;
  brief?: string;
  /** Paths added or changed this run, for the commit. */
  changed: Set<string>;
  /** What's left for the team: F-000's steps beyond the ones it always has. */
  todo: string[];
}

const git = (dir: string, ...args: string[]) => output('git', ['-C', dir, ...args]);
const read = (a: Adoption, path: string) => readFileSync(join(a.dir, path), 'utf8');

/** Writes a file that isn't there yet (from text, or by copying a template). Returns whether it did. */
function add(a: Adoption, path: string, content: string | { from: string }): boolean {
  const target = join(a.dir, path);
  if (existsSync(target)) return false;
  mkdirSync(dirname(target), { recursive: true });
  if (typeof content === 'string') writeFileSync(target, content);
  else cpSync(content.from, target);
  if (path.endsWith('.sh')) chmodSync(target, 0o755);
  a.changed.add(path);
  return true;
}

/** Appends to a file, creating it if need be. */
function append(a: Adoption, path: string, text: string): void {
  const target = join(a.dir, path);
  const before = existsSync(target) ? readFileSync(target, 'utf8') : '';
  appendFileSync(target, `${before && !before.endsWith('\n') ? '\n' : ''}${text}`);
  a.changed.add(path);
}

/** Every file in a template layer, as paths relative to it. */
function filesIn(layer: string): string[] {
  return readdirSync(layer, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(layer, join(entry.parentPath, entry.name)));
}

/** install and dev, from the lockfile and package.json. health is left to F-000. */
function projectJson(dir: string): { install: string; dev: string; health: string } {
  const pkgPath = join(dir, 'package.json');
  if (!existsSync(pkgPath)) return { install: '', dev: '', health: '' };
  const [, pm, install] = [
    ['pnpm-lock.yaml', 'pnpm', 'pnpm install --frozen-lockfile'],
    ['yarn.lock', 'yarn', 'yarn install --immutable'],
    ['bun.lock', 'bun', 'bun install --frozen-lockfile'],
    ['bun.lockb', 'bun', 'bun install --frozen-lockfile'],
    ['package-lock.json', 'npm', 'npm ci'],
  ].find(([file]) => existsSync(join(dir, file!))) ?? ['', 'npm', 'npm install'];
  let scripts: Record<string, string> = {};
  try {
    scripts = JSON.parse(readFileSync(pkgPath, 'utf8')).scripts ?? {};
  } catch {
    warn("package.json isn't valid JSON; leaving the dev command to F-000");
  }
  return { install: install!, dev: scripts.dev ? `${pm} run dev` : '', health: '' };
}

/**
 * Puts the .agent/ check in the repo's pre-commit hook: lefthook's commands, or husky's
 * script. Returns false when there's no hook it can safely add to.
 */
function wireHook(a: Adoption): boolean {
  const lefthook = ['lefthook.yml', '.lefthook.yml', 'lefthook.yaml', '.lefthook.yaml'].find((f) => existsSync(join(a.dir, f)));
  const husky = existsSync(join(a.dir, '.husky/pre-commit')) ? '.husky/pre-commit' : undefined;
  if ([lefthook, husky].some((file) => file && HAS_CHECK.test(read(a, file)))) return true;

  if (lefthook) {
    const lines = read(a, lefthook).split('\n');
    const start = lines.findIndex((l) => /^pre-commit:\s*$/.test(l));
    if (start === -1) {
      append(a, lefthook, `\npre-commit:\n  commands:\n    agent-state:\n      run: ${CHECK}\n`);
      return true;
    }
    const end = lines.findIndex((l, i) => i > start && /^\S/.test(l));
    const block = lines.slice(start + 1, end === -1 ? undefined : end);
    const at = block.findIndex((l) => /^\s+commands:\s*$/.test(l));
    if (at === -1) return false; // jobs:, scripts: or a shape this doesn't know
    const outer = /^\s*/.exec(block[at]!)![0];
    const next = block.slice(at + 1).find((l) => l.trim() && !l.trim().startsWith('#'));
    const inner = next ? /^\s*/.exec(next)![0] : `${outer}  `;
    const indent = inner.slice(outer.length) || '  ';
    lines.splice(start + 1 + at + 1, 0, `${inner}agent-state:`, `${inner}${indent}run: ${CHECK}`);
    writeFileSync(join(a.dir, lefthook), lines.join('\n'));
    a.changed.add(lefthook);
    return true;
  }
  if (husky) {
    append(a, husky, `${CHECK}\n`);
    return true;
  }
  return false;
}

/** F-000: what the team does first, so it can boot, check and work on the repo. */
function f000(todo: string[]): object {
  return {
    id: 'F-000',
    category: 'setup',
    description: 'Finish adopting the agent-kit layout, so the team can boot, check and work on this repo',
    steps: [
      ...todo,
      './.agent/init.sh starts the app from a fresh clone, and again in a git worktree at the same time, with its own ports (and database)',
      "AGENTS.md describes this repo's layout, commands and conventions, and SECURITY_CHECKLIST.md fits its stack",
      'Every check the repo has (format, lint, types, tests) runs in its git hooks, so a passing hook means a mergeable change',
    ],
    passes: false,
    attempts: 0,
    depends_on: [],
    parallel_ok: false,
    priority: 1,
    kind: 'feature',
  };
}

function addFiles(a: Adoption): void {
  // The scripts are ES modules. A new scripts/ folder says so, or Node warns on every run
  // in a CommonJS repo (a package.json without "type": "module").
  if (!existsSync(join(a.dir, 'scripts'))) add(a, 'scripts/package.json', '{ "type": "module" }\n');
  for (const layer of [AGENT_LAYER, ADOPT_LAYER])
    for (const path of filesIn(layer).filter((p) => p !== 'AGENTS.section.md')) add(a, path, { from: join(layer, path) });

  // Only for an init.sh that reads it: a project scaffolded before it keeps its own init.sh.
  if (read(a, '.agent/init.sh').includes('project.json') && add(a, '.agent/project.json', `${JSON.stringify(projectJson(a.dir), null, 2)}\n`))
    a.todo.push(
      'Fill in .agent/project.json: install, dev, and health (a URL that answers once the app is up), so ./.agent/init.sh can boot the app',
    );

  if (!existsSync(join(a.dir, '.env.example')))
    a.todo.push(
      'Add .env.example with every setting the app reads, each port as PORT or <NAME>_PORT and each Postgres database as a postgres:// URL, so scripts/env.ts gives every worktree its own',
    );
  else if (!/^(\w+_)?PORT=/m.test(read(a, '.env.example')))
    a.todo.push("Name the app's ports PORT or <NAME>_PORT in .env.example, so scripts/env.ts gives every worktree its own");

  const section = readFileSync(join(ADOPT_LAYER, 'AGENTS.section.md'), 'utf8');
  const agents = `# ${a.title}\n\nGuide for people and agents working in this repo. Adopted into the agent-kit layout.\n\n## Layout\n\n<!-- F-000: what lives where. -->\n\n## Commands\n\n<!-- F-000: install, run, test, and run a hook by hand. -->\n\n## Conventions\n\n<!-- F-000: how this repo does things. -->\n\n${section}`;
  // A project agent-kit scaffolded has these rules already, in its own words.
  if (!add(a, 'AGENTS.md', agents) && ![MARKER, SCAFFOLDED].some((s) => read(a, 'AGENTS.md').includes(s))) append(a, 'AGENTS.md', `\n${section}`);
  if (!add(a, 'CLAUDE.md', '@AGENTS.md\n') && !read(a, 'CLAUDE.md').includes('@AGENTS.md')) append(a, 'CLAUDE.md', '\n@AGENTS.md\n');

  const ignored = existsSync(join(a.dir, '.gitignore')) ? read(a, '.gitignore').split('\n').map((l) => l.trim()) : [];
  const missing = ['.env', '.agent/logs/'].filter((l) => !ignored.includes(l) && !ignored.includes(`/${l}`));
  if (missing.length) append(a, '.gitignore', `${missing.join('\n')}\n`);

  if (!wireHook(a))
    a.todo.push(`Add a pre-commit hook (lefthook or husky) that runs ${CHECK} and the repo's own checks; agents never skip it`);

  // Only a new list gets F-000: an existing one is the team's.
  add(a, '.agent/feature_list.json', `${JSON.stringify([f000(a.todo)], null, 2)}\n`);

  if (a.brief !== undefined && read(a, '.agent/BRIEF.md') === readFileSync(join(AGENT_LAYER, '.agent/BRIEF.md'), 'utf8')) {
    writeFileSync(join(a.dir, '.agent/BRIEF.md'), briefFile(a.brief));
    a.changed.add('.agent/BRIEF.md');
  }
  if (a.changed.size) {
    append(a, '.agent/DECISIONS.md', `${today()} — adopted the agent-kit layout (agent-kit ${KIT_VERSION}) — so an agent team can work on this repo\n`);
    append(
      a,
      '.agent/PROGRESS.md',
      `${today()} | lead | adopt | adopted the agent-kit layout via agent-kit ${KIT_VERSION} | F-000 first, then the Planner: GOAL, SPEC and feature list\n`,
    );
  }
}

function prBody(a: Adoption, added: string[]): string {
  const list = (items: string[]) => items.map((i) => `- ${i}`).join('\n');
  return `Brings this repo into the agent-kit layout, so an agent team (crew) can work on it. Nothing that was here is overwritten.

## Added or changed
${list(added.map((p) => `\`${p}\``))}

## Left for the team, as F-000
${a.todo.length ? list(a.todo) : '- Nothing beyond the checks below'}

F-000 also checks that \`./.agent/init.sh\` boots the app in a fresh clone and a worktree, and that the repo's checks run in its hooks.

Once this is merged: \`crew start\` (crew asks for its token the first time), and the team does F-000 first.

Made by agent-kit ${KIT_VERSION} (\`agent-kit adopt\`).`;
}

/** Pushes the branch and opens its PR, or finds the one already open. */
function openPr(a: Adoption, base: string, added: string[]): string {
  output('gh', ['auth', 'status']) ?? fail("gh isn't installed or signed in (gh auth login)");
  const slug = output('gh', ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'], a.dir) ?? fail(`${a.dir} has no GitHub repo for gh`);
  step(`Pushing ${BRANCH} and opening its pull request on ${slug}`);
  run('git', ['push', '-u', 'origin', BRANCH], { cwd: a.dir });
  ensureLabels(slug);
  const open = output('gh', ['pr', 'view', BRANCH, '--repo', slug, '--json', 'url,state', '-q', 'select(.state == "OPEN") | .url']);
  if (open) return open;
  return (
    output('gh', ['pr', 'create', '--repo', slug, '--base', base, '--head', BRANCH, '--title', 'chore: adopt the agent-kit layout', '--body', prBody(a, added)]) ??
    fail(`${BRANCH} was pushed, but its pull request wasn't opened`)
  );
}

export async function adopt(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      title: { type: 'string' },
      'brief-file': { type: 'string' },
      pr: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) return void console.log(USAGE);
  if (positionals.length > 1) fail('only one [dir] is allowed');

  const given = resolve(positionals[0] ?? '.');
  if (!existsSync(given)) fail(`${given} doesn't exist`);
  const dir = realpathSync(given);
  const top = git(dir, 'rev-parse', '--show-toplevel') ?? fail(`${dir} isn't a git repo`);
  if (realpathSync(top) !== dir) fail(`${dir} isn't the top of its git repo (that's ${top})`);
  git(dir, 'rev-parse', '--verify', '-q', 'HEAD') ?? fail(`${dir} has no commits yet`);
  const current = git(dir, 'branch', '--show-current');
  // On its own branch, uncommitted changes are an earlier run's, whose commit failed: carry on with them.
  if (git(dir, 'status', '--porcelain') && current !== BRANCH) fail(`${dir} has uncommitted changes; commit or stash them first`);
  checkNode();
  // It only lands in AGENTS.md's heading.
  const title = values.title ?? titleFromName(basename(dir).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
  if (title.includes('\n')) fail("--title can't contain newlines");

  const base = git(dir, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD')?.replace(/^origin\//, '');
  if (current !== BRANCH) {
    if (base && current !== base) warn(`${dir} is on ${current || 'a detached HEAD'}, not ${base}; ${BRANCH} starts from here`);
    run('git', ['switch', '-q', ...(git(dir, 'rev-parse', '--verify', '-q', `refs/heads/${BRANCH}`) ? [] : ['-c']), BRANCH], { cwd: dir });
  }

  const a: Adoption = { dir, title, brief: values['brief-file'] ? readBrief(values['brief-file']) : undefined, changed: new Set(), todo: [] };
  step(`Adopting ${dir} into the agent-kit layout, on ${BRANCH}`);
  addFiles(a);
  if (git(dir, 'status', '--porcelain')) {
    run('git', ['add', '-A'], { cwd: dir });
    // What's staged, this run's and any an earlier run left when its commit failed.
    const staged = git(dir, 'diff', '--cached', '--name-only')?.split('\n').filter(Boolean) ?? [];
    // Through the repo's own hooks, as every commit after it.
    run('git', ['commit', '-q', '-m', `chore: adopt the agent-kit layout (agent-kit ${KIT_VERSION})`], { cwd: dir });
    for (const path of staged) console.log(`  + ${path}`);
  } else console.log('  nothing to add: the agent-kit layout is already here');

  // Every path the branch adds or changes, this run or an earlier one.
  const added = (base && git(dir, 'diff', '--name-only', `origin/${base}...HEAD`)?.split('\n').filter(Boolean)) || [...a.changed];
  const pr = values.pr ? openPr(a, base ?? 'main', added) : '';

  console.log(`\nDone: ${dir}, on ${BRANCH}`);
  if (a.todo.length) console.log(`Left for the team, as F-000:\n${a.todo.map((t) => `  - ${t}`).join('\n')}`);
  console.log(pr ? `Next: review and merge ${pr}, then crew start.` : `Next: review ${BRANCH}, merge it, then crew start.`);
  console.log(`\nPROJECT_DIR=${dir}\nPROJECT_PR=${pr}`);
}
