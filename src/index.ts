import { adopt, upgrade } from './adopt.ts';
import { checkMachine } from './checks.ts';
import { publish } from './github.ts';
import { getOptions } from './options.ts';
import { scaffold } from './scaffold.ts';
import { check, done, error, tidy } from './ui.ts';
import { KitError } from './util.ts';

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv[0] === 'adopt') return adopt(argv.slice(1));
  if (argv[0] === 'upgrade') return upgrade(argv.slice(1));
  const o = await getOptions(argv);
  if (!o) return;

  check('Checking the machine', () => checkMachine(o));
  if (o.check) return;

  await scaffold(o);
  const { repo, issue } = o.github ? await publish(o) : { repo: '', issue: '' };

  done(
    `Created ${o.title}`,
    [
      ['folder', tidy(o.dir)],
      ['repo', repo],
      ['issue', issue],
      ['next', o.github ? '' : `cd ${tidy(o.dir)} && ./.agent/init.sh, then read AGENTS.md`],
    ],
    { PROJECT_DIR: o.dir, PROJECT_REPO: repo, PROJECT_ISSUE: issue },
  );
}

main().catch((e: unknown) => {
  // Ctrl+C or Ctrl+D at a question.
  if (e instanceof Error && e.name === 'AbortError') e = new KitError('cancelled');
  error(e instanceof KitError ? e.message : String(e));
  process.exit(1);
});
