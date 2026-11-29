import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Options, usesPostgres, VARIANT_LAYERS } from './options.ts';
import { E2E_CACHE, fail, KIT_DIR, output, warn } from './util.ts';

/** Paths of the template layers for these options, in copy order. */
export function layers(o: Options): string[] {
  const { stack, db = o.db } = VARIANT_LAYERS[o.variant];
  return [
    // The agent team's files, which `agent-kit adopt` also brings to an existing repo.
    join(KIT_DIR, 'templates/agent'),
    join(KIT_DIR, 'templates/shared'),
    join(KIT_DIR, 'templates', stack, 'base'),
    ...(db ? [join(KIT_DIR, 'templates', stack, `db-${db}`)] : []),
    // Files every Postgres variant shares, whichever stack it's on.
    ...(usesPostgres(o) ? [join(KIT_DIR, 'templates/postgres')] : []),
    join(KIT_DIR, 'templates/ui', o.ui ?? ''),
  ];
}

/** "24.8.1" or ">=24.8" -> [24, 8] */
function majorMinor(version: string): [number, number] {
  const [, major = '0', minor = '0'] = /(\d+)(?:\.(\d+))?/.exec(version) ?? [];
  return [Number(major), Number(minor)];
}

/** The template's package.json, which declares the Node.js and pnpm versions. */
const templatePackage = () => JSON.parse(readFileSync(join(KIT_DIR, 'templates/shared/package.json'), 'utf8'));

/** git, and the Node.js the template's scripts need (scripts/env.ts and the .agent/ check run on it). */
export function checkNode(): void {
  if (output('git', ['--version']) === null) fail('git is not installed');
  const { engines } = templatePackage();
  const [needMajor, needMinor] = majorMinor(engines.node);
  const [major, minor] = majorMinor(process.versions.node);
  if (major < needMajor || (major === needMajor && minor < needMinor))
    fail(`Node.js ${engines.node} is needed (found ${process.version})`);
}

/** Everything that can fail before a file is written. Fills in o.owner for --github. */
export function checkMachine(o: Options): void {
  if (existsSync(o.dir)) fail(`${o.dir} already exists`);
  checkNode();

  // pnpm 10 and older can't switch to the declared major.
  const pkg = templatePackage();
  const pnpm = output('pnpm', ['--version']) ?? fail('pnpm is not installed');
  const [pnpmMajor] = majorMinor(pkg.packageManager);
  if (majorMinor(pnpm)[0] !== pnpmMajor) fail(`pnpm ${pnpmMajor} is needed (found ${pnpm})`);

  if (o.github && usesPostgres(o)) {
    // The first push runs e2e against the database, so check the server answers before
    // anything is created.
    const url = new URL(process.env.DATABASE_URL ?? 'postgres://127.0.0.1:5432');
    const port = url.port || '5432';
    const probe = `require('net').connect(${port}, ${JSON.stringify(url.hostname)}).on('connect', () => process.exit(0)).on('error', () => process.exit(1)).setTimeout(3000, () => process.exit(1))`;
    if (output(process.execPath, ['-e', probe]) === null)
      fail(`no Postgres answers at ${url.hostname}:${port} (homenix's shared server, or DATABASE_URL), and the first push runs e2e against it`);
  }

  if (o.github) {
    o.owner ??= output('gh', ['api', 'user', '-q', '.login']) ?? fail("gh isn't installed or signed in (gh auth login)");
    if (output('gh', ['repo', 'view', `${o.owner}/${o.name}`]) !== null) fail(`github.com/${o.owner}/${o.name} already exists`);
    // The first push runs the pre-push e2e hook, which replays agent steps from the cache.
    if (!readdirSync(join(KIT_DIR, 'templates/shared', E2E_CACHE)).some((f) => f.endsWith('.json')))
      fail("agent-kit's e2e replay cache is missing, so the first push would fail (re-record it: pnpm record-cache)");
  }

  if (!/"loggedIn":\s*true/.test(output('claude', ['auth', 'status']) ?? ''))
    warn("Claude Code isn't signed in; the Builder can't record e2e steps until you run `claude` and sign in");
}
