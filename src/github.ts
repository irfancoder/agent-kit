import type { Options } from './options.ts';
import { check, task } from './ui.ts';
import { fail, output, run } from './util.ts';

// Only what the issue adds; AGENTS.md holds the rules.
const PLAN_ISSUE = `Read \`AGENTS.md\`, then plan the project from \`.agent/BRIEF.md\`: \`GOAL.md\`, \`SPEC.md\` and \`feature_list.json\`.

Then open the issues the team works from, each labelled \`ready\` once nothing it depends on is still open: the design ticket first (its steps: "Setting the look" in \`.agent/DESIGN.md\`), then one per feature. For a question only the owner can answer, comment here with your recommendation and add \`needs-decision\`.`;

/** The labels the team works with: `ready` for issues it can pick up, `needs-decision` for the owner. */
export function ensureLabels(slug: string): void {
  for (const [label, color, description] of [
    ['ready', '0e8a16', 'Can be picked up now'],
    ['needs-decision', 'd93f0b', 'Waiting on the owner'],
  ]) {
    run('gh', ['label', 'create', label, '--repo', slug, '--color', color, '--description', description, '--force'], {
      stdio: 'ignore',
    });
  }
}

/** Creates the private repo, pushes main (through the pre-push hook), and opens the Planner's issue. */
export async function publish(o: Options): Promise<{ repo: string; issue: string }> {
  const here = { cwd: o.dir };
  await task('Installing the e2e browser for the pre-push hook (cached per machine)', 'pnpm', ['--dir', 'packages/e2e', 'exec', 'playwright', 'install', '--only-shell', 'chromium'], { ...here, quiet: true });

  const slug = `${o.owner}/${o.name}`;
  await task(`Creating github.com/${slug} and pushing, through the pre-push hook`, 'gh', ['repo', 'create', slug, '--private', '--source', '.', '--remote', 'origin', '--push'], here);
  const repo = `https://github.com/${slug}`;
  const issue = check("Opening the Planner's issue", () => {
    ensureLabels(slug);
    return (
      output('gh', ['issue', 'create', '--repo', slug, '--label', 'ready', '--title', 'Plan the project from the brief', '--body', PLAN_ISSUE]) ??
      fail(`the repo was created (${repo}) but the Planner's issue wasn't`)
    );
  });
  return { repo, issue };
}
