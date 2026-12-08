import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { checkNode } from './checks.ts';
import { ensureLabels } from './github.ts';
import { readBrief, titleFromName } from './options.ts';
import { dim, done, green, step, tidy, warn } from './ui.ts';
import { briefFile, fail, KIT_DIR, KIT_VERSION, output, run, today } from './util.ts';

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

const UPGRADE_USAGE = `agent-kit upgrade [dir] [options]

Brings a project that an older agent-kit scaffolded or adopted up to this version's
.agent/ layout. It replaces agent-kit's own files (scripts/check-agent-state.ts,
.agent/feature_list.schema.json, .agent/.gitattributes, the product-translate skill), adds
the product layer's starting files (.agent/product/) and moves each feature's review
state (passes, attempts) out of feature_list.json into .agent/state/<id>.json. It commits
on the branch agent-kit/upgrade, never on the default branch.

  --pr                     Push the branch and open a pull request (needs gh)
  -h, --help               Show this

[dir] defaults to the current folder. Run it again to pick up where it stopped. The last
lines printed are PROJECT_DIR= and PROJECT_PR=.`;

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

/** agent-kit's own files in a project: an upgrade replaces them with this version's. */
const KIT_OWNED = [
  'scripts/check-agent-state.ts',
  '.agent/feature_list.schema.json',
  '.agent/.gitattributes',
  '.claude/skills/product-translate/SKILL.md',
];
/** The product layer's starting files: an upgrade adds them where they're missing, and never replaces them. */
const PRODUCT_STARTER = ['.agent/product/roles.yaml', '.agent/product/glossary.yaml', '.agent/product/features/.gitkeep'];
/** The same for a scaffolded project's files, which an adopted repo doesn't have. */
const KIT_OWNED_SCAFFOLDED = ['packages/e2e/scripts/pre-push.ts'];
/** templates/shared: a scaffolded project's files. */
const SHARED_LAYER = join(KIT_DIR, 'templates/shared');
/** Earlier lefthook.yml blocks (agent-kit before 0.6.0), and this version's. */
const HOOK_BLOCKS: [string, string][] = [
  ['    typecheck:\n      run: pnpm typecheck\n', '    typecheck:\n      exclude: [".agent/**"]\n      run: pnpm typecheck\n'],
  ['    test:\n      run: pnpm turbo run test\n', '    test:\n      exclude: [".agent/**"]\n      run: pnpm turbo run test\n'],
  [
    '    # The @smoke e2e tests; the reviewer runs the whole suite (pnpm e2e).\n    e2e-smoke:\n      run: pnpm e2e:smoke\n',
    '    # The @smoke e2e tests, then the e2e tests this branch changed or touched; the\n    # reviewer runs the whole suite (pnpm e2e).\n    e2e:\n      exclude: [".agent/**"]\n      run: node packages/e2e/scripts/pre-push.ts\n',
  ],
];
/** The line in AGENTS.md (both templates) that the state paragraph goes before. */
const TOOL_LINE = 'The tool that runs the agents';
/** The paragraph about .agent/state/, as the adopt template has it. */
const stateNote = (): string => /^Each feature's review state.*\n\n/m.exec(readFileSync(join(ADOPT_LAYER, 'AGENTS.section.md'), 'utf8'))![0];
/** The paragraph about .agent/product/, as the adopt template has it. */
const productNote = (): string => /^`product\/` is the product layer.*\n\n/m.exec(readFileSync(join(ADOPT_LAYER, 'AGENTS.section.md'), 'utf8'))![0];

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

/** Writes a file, its folder too, and records it for the commit. */
function write(a: Adoption, path: string, text: string): void {
  mkdirSync(dirname(join(a.dir, path)), { recursive: true });
  writeFileSync(join(a.dir, path), text);
  a.changed.add(path);
}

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
/** The package manager the lockfile says the repo uses, and its install command. */
function packageManager(dir: string): { pm: string; install: string } {
  const [, pm, install] = [
    ['pnpm-lock.yaml', 'pnpm', 'pnpm install --frozen-lockfile'],
    ['yarn.lock', 'yarn', 'yarn install --immutable'],
    ['bun.lock', 'bun', 'bun install --frozen-lockfile'],
    ['bun.lockb', 'bun', 'bun install --frozen-lockfile'],
    ['package-lock.json', 'npm', 'npm ci'],
  ].find(([file]) => existsSync(join(dir, file!))) ?? ['', 'npm', 'npm install'];
  return { pm: pm!, install: install! };
}

/** package.json's scripts, or none if there's no package.json or it isn't valid JSON. */
function scriptsOf(dir: string): Record<string, string> | undefined {
  const pkgPath = join(dir, 'package.json');
  if (!existsSync(pkgPath)) return undefined;
  try {
    return JSON.parse(readFileSync(pkgPath, 'utf8')).scripts ?? {};
  } catch {
    return undefined;
  }
}

/** install and dev, from the lockfile and package.json. health is left to F-000. */
function projectJson(dir: string): { install: string; dev: string; e2e: string; health: string } {
  if (!existsSync(join(dir, 'package.json'))) return { install: '', dev: '', e2e: '', health: '' };
  const { pm, install } = packageManager(dir);
  const scripts = scriptsOf(dir);
  if (!scripts) warn("package.json isn't valid JSON; leaving the dev command to F-000");
  // e2e stays empty: init.sh --e2e then starts dev.
  return { install, dev: scripts?.dev ? `${pm} run dev` : '', e2e: '', health: '' };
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
  // Once per version: a rerun from a fresh checkout adds again whatever the repo ignores
  // (a .gitignore'd .claude/, say), and that alone isn't a new adoption.
  const logged = `adopted the agent-kit layout (agent-kit ${KIT_VERSION})`;
  const decisions = existsSync(join(a.dir, '.agent/DECISIONS.md')) ? read(a, '.agent/DECISIONS.md') : '';
  if (a.changed.size && !decisions.includes(logged)) {
    append(a, '.agent/DECISIONS.md', `${today()} — ${logged} — so an agent team can work on this repo\n`);
    append(
      a,
      '.agent/PROGRESS.md',
      `${today()} | lead | adopt | adopted the agent-kit layout via agent-kit ${KIT_VERSION} | F-000 first, then the Planner: GOAL, SPEC and feature list\n`,
    );
  }
}

/**
 * A scaffolded project's hooks: the pre-push script, and lefthook.yml's blocks as this
 * version has them, where the project still has agent-kit's earlier ones. Blocks the
 * project changed itself get a warning instead.
 */
function upgradeHooks(a: Adoption): void {
  if (!existsSync(join(a.dir, 'packages/e2e/package.json')) || !existsSync(join(a.dir, 'lefthook.yml'))) return;
  for (const path of KIT_OWNED_SCAFFOLDED) refresh(a, SHARED_LAYER, path);
  const hooks = read(a, 'lefthook.yml');
  const next = HOOK_BLOCKS.reduce((text, [before, after]) => text.replace(before, after), hooks);
  if (next !== hooks) write(a, 'lefthook.yml', next);
  if (HOOK_BLOCKS.some(([, after]) => !next.includes(after)))
    warn("lefthook.yml isn't agent-kit's: give typecheck, test and the pre-push e2e `exclude: [\".agent/**\"]`, and have pre-push run node packages/e2e/scripts/pre-push.ts");
}

/** A file of agent-kit's in the project, written from the layer when it's missing or differs. */
function refresh(a: Adoption, layer: string, path: string): void {
  const from = readFileSync(join(layer, path), 'utf8');
  if (!existsSync(join(a.dir, path)) || read(a, path) !== from) write(a, path, from);
}

/** The upgrade: agent-kit's own files at this version, and review state out of the shared list. */
function upgradeFiles(a: Adoption): void {
  for (const path of KIT_OWNED) refresh(a, AGENT_LAYER, path);
  // A repo that has a product layer of its own already keeps it.
  if (!existsSync(join(a.dir, '.agent/product'))) for (const path of PRODUCT_STARTER) add(a, path, { from: join(AGENT_LAYER, path) });

  upgradeHooks(a);

  // A shared list that every review edited made every open PR conflict; one file per feature can't.
  const list = JSON.parse(read(a, '.agent/feature_list.json')) as Record<string, unknown>[];
  let moved = false;
  for (const item of list) {
    if (!('passes' in item || 'attempts' in item)) continue;
    const { passes = false, attempts = 0 } = item;
    delete item.passes;
    delete item.attempts;
    moved = true;
    if (passes || attempts) write(a, `.agent/state/${item.id}.json`, `${JSON.stringify({ passes, attempts }, null, 2)}\n`);
  }
  if (moved) write(a, '.agent/feature_list.json', `${JSON.stringify(list, null, 2)}\n`);

  // A union merge needs every line to end, the last one included (append adds the missing newline).
  for (const log of ['.agent/PROGRESS.md', '.agent/DECISIONS.md']) {
    const text = existsSync(join(a.dir, log)) ? read(a, log) : '';
    if (text && !text.endsWith('\n')) append(a, log, '');
  }

  // The paragraphs an older AGENTS.md is missing, each before the line about the tool.
  const notes: [string, () => string, string][] = [
    ['state/<id>.json', stateNote, '.agent/state/'],
    ['product-translate', productNote, '.agent/product/'],
  ];
  for (const [has, note, what] of notes) {
    const agents = existsSync(join(a.dir, 'AGENTS.md')) ? read(a, 'AGENTS.md') : '';
    if (!agents || agents.includes(has)) continue;
    if (agents.includes(TOOL_LINE)) write(a, 'AGENTS.md', agents.replace(TOOL_LINE, `${note()}${TOOL_LINE}`));
    else warn(`AGENTS.md has no agent-kit section to note ${what} in; add a line about it yourself`);
  }

  // Once per version, so a rerun (after a failed commit) doesn't log it again. In the
  // file's own style: a project whose decisions are "- " bullets gets one too.
  const decisions = existsSync(join(a.dir, '.agent/DECISIONS.md')) ? read(a, '.agent/DECISIONS.md') : '';
  const logged = `upgraded the agent-kit layout (agent-kit ${KIT_VERSION})`;
  if (a.changed.size && !decisions.includes(logged)) {
    const bullet = /^- /.test(decisions.trimEnd().split('\n').at(-1) ?? '') ? '- ' : '';
    append(a, '.agent/DECISIONS.md', `${bullet}${today()} — ${logged}: review state in .agent/state/, the logs merge line by line, the product layer in .agent/product/ — so PRs stop conflicting in feature_list.json and the logs, and the product can be read without the code\n`);
    append(a, '.agent/PROGRESS.md', `${today()} | lead | upgrade | upgraded the agent-kit layout via agent-kit ${KIT_VERSION} | carry on\n`);
  }
  formatChanged(a);
}

/**
 * The repo's own formatter (package.json's format script) on the files this run wrote,
 * so the pre-commit check passes, and a rerun leaves what's already committed alone.
 */
function formatChanged(a: Adoption): void {
  const files = [...a.changed].filter((p) => existsSync(join(a.dir, p)));
  if (!files.length || !scriptsOf(a.dir)?.format) return;
  const { pm } = packageManager(a.dir);
  if (output(pm, ['run', 'format', ...(pm === 'npm' ? ['--'] : []), ...files], a.dir) === null)
    warn(`${pm} run format didn't succeed (is the repo installed?); format the changed files before committing`);
}

/** A run of adopt or upgrade: its branch, how it describes itself, and its work. */
interface Job {
  name: 'adopt' | 'upgrade';
  usage: string;
  branch: string;
  /** Options beyond --pr and --help. */
  options: Record<string, { type: 'string' }>;
  /** "Adopting X into the agent-kit layout" */
  doing: (dir: string) => string;
  /** The commit subject and the PR's title. */
  subject: string;
  /** What it says when there's nothing to change. */
  nothing: string;
  /** The command to run once its PR is merged. */
  next: string;
  body: (a: Adoption, added: string[]) => string;
  work: (a: Adoption) => void;
  /** Checked before it starts: why it can't run on this repo, if it can't. */
  refuse?: (dir: string) => string | undefined;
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

function upgradeBody(a: Adoption, added: string[]): string {
  return `Brings this project up to agent-kit ${KIT_VERSION}'s \`.agent/\` layout, so pull requests stop conflicting in the shared agent files.

- Each feature's review state (\`passes\`, \`attempts\`) moves out of \`feature_list.json\` into \`.agent/state/<id>.json\`, which only the Reviewer writes. A feature with no file hasn't passed and has no attempts.
- \`.agent/.gitattributes\` merges \`PROGRESS.md\` and \`DECISIONS.md\` line by line (\`merge=union\`), so two PRs that both append never conflict there on a local rebase.
- agent-kit's own files (\`scripts/check-agent-state.ts\`, \`.agent/feature_list.schema.json\`, the \`product-translate\` skill) are this version's.
- \`.agent/product/\` is the product layer: what the app does now, in plain language. It starts empty (or keeps what the project has); the \`product-translate\` skill fills it, and each PR that changes what users see keeps it current.

## Changed
${added.map((p) => `- \`${p}\``).join('\n')}

Merge it before the crew's next start: crew reads review state from \`.agent/state/\`.

Made by agent-kit ${KIT_VERSION} (\`agent-kit upgrade\`).`;
}

const ADOPT: Job = {
  name: 'adopt',
  usage: USAGE,
  branch: 'agent-kit/adopt',
  options: { title: { type: 'string' }, 'brief-file': { type: 'string' } },
  doing: (dir) => `Adopting ${dir} into the agent-kit layout`,
  subject: 'chore: adopt the agent-kit layout',
  nothing: 'the agent-kit layout is already here',
  next: 'crew start',
  body: prBody,
  work: addFiles,
};

const UPGRADE: Job = {
  name: 'upgrade',
  usage: UPGRADE_USAGE,
  branch: 'agent-kit/upgrade',
  options: {},
  doing: (dir) => `Upgrading ${dir} to agent-kit ${KIT_VERSION}'s layout`,
  subject: 'chore: upgrade the agent-kit layout',
  nothing: `already at agent-kit ${KIT_VERSION}'s layout`,
  next: 'crew start or resume',
  body: upgradeBody,
  work: upgradeFiles,
  refuse: (dir) => (existsSync(join(dir, '.agent/feature_list.json')) ? undefined : `${dir} isn't in the agent-kit layout yet; run agent-kit adopt`),
};

/** Pushes the branch and opens its PR, or finds the one already open. */
function openPr(job: Job, a: Adoption, base: string, added: string[]): string {
  output('gh', ['auth', 'status']) ?? fail("gh isn't installed or signed in (gh auth login)");
  const slug = output('gh', ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'], a.dir) ?? fail(`${a.dir} has no GitHub repo for gh`);
  step(`Pushing ${job.branch} and opening its pull request on ${slug}`);
  run('git', ['push', '-u', 'origin', job.branch], { cwd: a.dir });
  ensureLabels(slug);
  const open = output('gh', ['pr', 'view', job.branch, '--repo', slug, '--json', 'url,state', '-q', 'select(.state == "OPEN") | .url']);
  if (open) return open;
  return (
    output('gh', ['pr', 'create', '--repo', slug, '--base', base, '--head', job.branch, '--title', job.subject, '--body', job.body(a, added)]) ??
    fail(`${job.branch} was pushed, but its pull request wasn't opened`)
  );
}

export const adopt = (argv: string[]): Promise<void> => onBranch(ADOPT, argv);
export const upgrade = (argv: string[]): Promise<void> => onBranch(UPGRADE, argv);

/** adopt or upgrade: the job's work on its own branch, committed through the repo's hooks. */
async function onBranch(job: Job, argv: string[]): Promise<void> {
  const { values: parsed, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { ...job.options, pr: { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h', default: false } },
  });
  // The job's own options are all strings.
  const values = parsed as { pr: boolean; help: boolean } & Record<string, string | undefined>;
  if (values.help) return void console.log(job.usage);
  if (positionals.length > 1) fail('only one [dir] is allowed');

  const given = resolve(positionals[0] ?? '.');
  if (!existsSync(given)) fail(`${given} doesn't exist`);
  const dir = realpathSync(given);
  const top = git(dir, 'rev-parse', '--show-toplevel') ?? fail(`${dir} isn't a git repo`);
  if (realpathSync(top) !== dir) fail(`${dir} isn't the top of its git repo (that's ${top})`);
  git(dir, 'rev-parse', '--verify', '-q', 'HEAD') ?? fail(`${dir} has no commits yet`);
  const current = git(dir, 'branch', '--show-current');
  // On its own branch, uncommitted changes are an earlier run's, whose commit failed: carry on with them.
  if (git(dir, 'status', '--porcelain') && current !== job.branch) fail(`${dir} has uncommitted changes; commit or stash them first`);
  checkNode();
  const refused = job.refuse?.(dir);
  if (refused) fail(refused);
  // It only lands in AGENTS.md's heading.
  const title = values.title ?? titleFromName(basename(dir).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
  if (title.includes('\n')) fail("--title can't contain newlines");

  const base = git(dir, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD')?.replace(/^origin\//, '');
  if (current !== job.branch) {
    if (base && current !== base) warn(`${dir} is on ${current || 'a detached HEAD'}, not ${base}; ${job.branch} starts from here`);
    run('git', ['switch', '-q', ...(git(dir, 'rev-parse', '--verify', '-q', `refs/heads/${job.branch}`) ? [] : ['-c']), job.branch], { cwd: dir });
  }

  const briefPath = values['brief-file'];
  const a: Adoption = { dir, title, brief: briefPath ? readBrief(briefPath) : undefined, changed: new Set(), todo: [] };
  step(`${job.doing(dir)}, on ${job.branch}`);
  job.work(a);
  if (git(dir, 'status', '--porcelain')) {
    run('git', ['add', '-A'], { cwd: dir });
    // What's staged, this run's and any an earlier run left when its commit failed.
    const staged = git(dir, 'diff', '--cached', '--name-only')?.split('\n').filter(Boolean) ?? [];
    // Through the repo's own hooks, as every commit after it.
    run('git', ['commit', '-q', '-m', `${job.subject} (agent-kit ${KIT_VERSION})`], { cwd: dir });
    for (const path of staged) console.log(`  ${green('+')} ${path}`);
  } else console.log(`  ${dim(`nothing to change: ${job.nothing}`)}`);

  // Every path the branch adds or changes, this run or an earlier one.
  const added = (base && git(dir, 'diff', '--name-only', `origin/${base}...HEAD`)?.split('\n').filter(Boolean)) || [...a.changed];
  const pr = values.pr ? openPr(job, a, base ?? 'main', added) : '';

  if (a.todo.length) console.log(`\nLeft for the team, as F-000:\n${a.todo.map((t) => `  - ${t}`).join('\n')}`);
  done(
    'Done',
    [
      ['folder', tidy(dir)],
      ['branch', job.branch],
      ['pr', pr],
      ['next', pr ? `review and merge the PR, then ${job.next}` : `review ${job.branch}, merge it, then ${job.next}`],
    ],
    { PROJECT_DIR: dir, PROJECT_PR: pr },
  );
}
