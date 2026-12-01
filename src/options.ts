import { existsSync, readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { type Choice, confirm, multiselect, select, text } from './prompts.ts';
import { banner, bold, box, tidy } from './ui.ts';
import { fail, untilde } from './util.ts';

const USAGE = `agent-kit [dir] [options]
agent-kit adopt [dir] [options]   (an existing repo: agent-kit adopt --help)

Creates a project in IRFANCODER's stack, ready for an agent team.

  --name <name>            Project name in kebab-case (defaults to the folder name)
  --title <title>          Display name (defaults to the name in Title Case)
  --variant <variant>      node-postgres (default), node-sqlite or hono-cloudflare
  --db <db>                hono-cloudflare only: hyperdrive (default) or d1
  --ui <library>           Headless components: base-ui (default, stable) or ui-sdk (beta)
  --brief-file <path|->    The owner's brief, word for word, for .agent/BRIEF.md ("-": stdin)
  --reason <text>          Why this variant, logged in .agent/DECISIONS.md
  --github                 Create the private GitHub repo, push, and open the Planner's issue
  --owner <owner>          GitHub owner for --github (default: the signed-in gh user)
  --check                  Check the options and the machine, then stop
  -y, --yes                Don't ask: use the defaults for anything not given
  -h, --help               Show this

[dir] defaults to ./<name>. Anything not given is asked for, unless --yes is set or
nobody is at a terminal (an agent, CI). The last lines printed are PROJECT_DIR=,
PROJECT_REPO= and PROJECT_ISSUE=.`;

/**
 * Each variant's templates: templates/<stack>/base, then templates/<stack>/db-<db>. A
 * variant without a fixed db takes --db. The first is the default.
 */
export const VARIANT_LAYERS = {
  'node-postgres': { stack: 'node', db: 'postgres' },
  'node-sqlite': { stack: 'node', db: 'sqlite' },
  'hono-cloudflare': { stack: 'hono-cloudflare', db: undefined },
} as const;
export type Variant = keyof typeof VARIANT_LAYERS;
export const VARIANTS = Object.keys(VARIANT_LAYERS) as Variant[];
export type Db = 'hyperdrive' | 'd1';
/** Headless component libraries, one per templates/ui/<name>. The first is the default. */
export const UIS = ['base-ui', 'ui-sdk'] as const;
export type Ui = (typeof UIS)[number];

// What each choice is, for the questions.
const VARIANT_CHOICES: Choice<Variant>[] = [
  { value: 'node-postgres', hint: 'Fastify on Node.js, Postgres on the shared server' },
  { value: 'node-sqlite', hint: "Fastify on Node.js, SQLite in a file: nothing to run" },
  { value: 'hono-cloudflare', hint: 'Hono on Cloudflare Workers' },
];
const DB_CHOICES: Choice<Db>[] = [
  { value: 'hyperdrive', hint: 'Postgres through Hyperdrive' },
  { value: 'd1', hint: "Cloudflare's SQLite" },
];
const UI_CHOICES: Choice<Ui>[] = [
  { value: 'base-ui', hint: 'Base UI, stable' },
  { value: 'ui-sdk', hint: 'ui-sdk, beta and changing quickly' },
];
const EXTRA_CHOICES: Choice<'github' | 'brief'>[] = [
  { value: 'github', label: 'GitHub repo', hint: "private, pushed, with the Planner's issue (needs gh)" },
  { value: 'brief', label: "Owner's brief", hint: 'add it now from a file, rather than later' },
];

export interface Options {
  dir: string;
  name: string;
  title: string;
  variant: Variant;
  db?: Db;
  ui?: Ui;
  brief?: string;
  reason?: string;
  github: boolean;
  owner?: string;
  check: boolean;
}

const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

export function titleFromName(name: string): string {
  return name.replace(/(^|-)([a-z0-9])/g, (_, dash: string, c: string) => (dash ? ' ' : '') + c.toUpperCase());
}

/** What's wrong with a project name, if anything. */
function nameProblem(name: string): string | undefined {
  if (!NAME.test(name)) return 'must be kebab-case (for example budget-tracker)';
  if (name === 'kitapp') return "can't be the template placeholder 'kitapp'";
  if (name.length > 50) return 'must be 50 characters or fewer';
  return undefined;
}

/** The title lands inside TS and JSON string literals. */
const titleProblem = (title: string) => (/['"\\\n]/.test(title) ? "can't contain quotes, backslashes or newlines" : undefined);

function validate(o: Options): Options & { ui: Ui } {
  const name = nameProblem(o.name);
  if (name) fail(`--name ${name}`);
  const title = titleProblem(o.title);
  if (title) fail(`--title ${title}`);
  if (!VARIANTS.includes(o.variant)) fail(`--variant must be ${VARIANTS.join(', ')}`);
  if (o.variant !== 'hono-cloudflare' && o.db) fail('--db only applies to --variant hono-cloudflare');
  if (o.variant === 'hono-cloudflare') {
    o.db ??= 'hyperdrive';
    if (o.db !== 'hyperdrive' && o.db !== 'd1') fail('--db must be hyperdrive or d1');
  }
  o.ui ??= UIS[0];
  if (!UIS.includes(o.ui)) fail(`--ui must be ${UIS.join(' or ')}`);
  if (o.brief !== undefined && !o.brief.trim()) fail('the brief is empty');
  return o as Options & { ui: Ui };
}

/** Whether the project's database is Postgres (on homenix's shared server), not SQLite or D1. */
export function usesPostgres(o: Options): boolean {
  return o.variant === 'node-postgres' || o.db === 'hyperdrive';
}

/** "node-postgres" or "hono-cloudflare with d1" */
const stack = (variant: string, db?: string) => (db ? `${variant} with ${db}` : variant);

/** "node-postgres, base-ui" or "hono-cloudflare with d1, ui-sdk" */
export function describe(o: Options): string {
  return `${stack(o.variant, o.db)}, ${o.ui}`;
}

/** The project's folder, from [dir] or the answer to "Folder". */
function projectDir(dir: string): string {
  return resolve(untilde(dir));
}

/** What's wrong with a brief's path, if anything, for the question. */
function briefProblem(path: string): string | undefined {
  if (!path) return "the brief's path, or Ctrl+C to stop";
  try {
    return readFileSync(projectDir(path), 'utf8').trim() ? undefined : 'that file is empty';
  } catch {
    return `can't read ${path}`;
  }
}

export function readBrief(path: string): string {
  try {
    return readFileSync(path === '-' ? 0 : path, 'utf8');
  } catch {
    return fail(`can't read the brief from ${path === '-' ? 'stdin' : path}`);
  }
}

/** Parses the command line, then asks for whatever is missing when someone is at a terminal. */
export async function getOptions(argv: string[]): Promise<(Options & { ui: Ui }) | null> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      name: { type: 'string' },
      title: { type: 'string' },
      variant: { type: 'string' },
      db: { type: 'string' },
      ui: { type: 'string' },
      'brief-file': { type: 'string' },
      reason: { type: 'string' },
      github: { type: 'boolean', default: false },
      owner: { type: 'string' },
      check: { type: 'boolean', default: false },
      yes: { type: 'boolean', short: 'y', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return null;
  }
  if (positionals.length > 1) fail('only one [dir] is allowed');
  const briefFile = values['brief-file'];
  const interactive = !values.yes && briefFile !== '-' && process.stdin.isTTY && process.stdout.isTTY;

  let dirArg = positionals[0];
  let name = values.name ?? (dirArg ? basename(resolve(dirArg)) : undefined);
  let title = values.title;
  let variant = values.variant;
  let db = values.db;
  let ui = values.ui;
  let brief = briefFile ? readBrief(briefFile) : undefined;
  let github = values.github;

  if (interactive) {
    // The banner comes with the first question; a run given everything goes straight on.
    let asked = false;
    const ask = <T>(question: () => Promise<T>): Promise<T> => {
      if (!asked) banner('Start a project, ready for an agent team');
      asked = true;
      return question();
    };
    name ??= await ask(() => text('Project name', { hint: 'kebab-case, like budget-tracker', check: nameProblem }));
    title ??= await ask(() => text('Display name', { initial: titleFromName(name!), check: titleProblem }));
    variant ??= await ask(() => select('Stack', VARIANT_CHOICES));
    if (variant === 'hono-cloudflare') db ??= await ask(() => select('Database', DB_CHOICES));
    ui ??= await ask(() => select('Components', UI_CHOICES));
    dirArg ??= await ask(() =>
      text('Folder', {
        initial: `./${name}`,
        paths: true,
        check: (dir) => (existsSync(projectDir(dir)) ? `${tidy(projectDir(dir))} already exists` : undefined),
      }),
    );

    // The add-ons not already chosen on the command line.
    const extras = EXTRA_CHOICES.filter((c) => (c.value === 'github' ? !github : !briefFile));
    const picked = extras.length ? await ask(() => multiselect('Extras', extras)) : [];
    github ||= picked.includes('github');
    if (picked.includes('brief')) {
      const path = await text("Path to the owner's brief", { check: briefProblem, paths: true });
      brief = readBrief(projectDir(path));
    }

    if (asked) {
      console.log();
      box(
        [
          ['name', name],
          ['title', title],
          ['stack', stack(variant, db)],
          ['components', ui],
          ['folder', tidy(projectDir(dirArg))],
          ['brief', brief === undefined ? 'later' : 'added'],
          ['github', github ? 'private repo, pushed, with the Planner\'s issue' : 'no'],
        ],
        bold('Ready to create'),
      );
      if (!(await confirm('Create it?'))) fail('cancelled');
      console.log();
    }
  }

  if (!name) fail('pass a [dir] or --name');
  return validate({
    dir: projectDir(dirArg ?? `./${name}`),
    name,
    title: title || titleFromName(name),
    variant: (variant ?? VARIANTS[0]) as Variant,
    db: db as Db | undefined,
    ui: (ui || undefined) as Ui | undefined,
    brief,
    reason: values.reason,
    github,
    owner: values.owner,
    check: values.check,
  });
}
