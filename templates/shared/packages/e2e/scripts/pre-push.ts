// The pre-push hook's e2e tests: the @smoke tests, then every other e2e test that
// Playwright's --only-changed picks for this branch (in a test file the branch changed,
// or one that imports a file it changed), so a pushed head has passed its own e2e tests
// as well as the core journeys. lefthook runs it from the repo root. Each run reuses the
// app already up on .env's ports, or builds and starts one (playwright.config.ts).
import { execFileSync } from 'node:child_process';

const pnpm = (...args: string[]) => execFileSync('pnpm', args, { stdio: 'inherit' });

/** Where this branch left origin's default branch, or null in a repo with no origin yet. */
function forkPoint(): string | null {
  for (const ref of ['origin/HEAD', 'origin/main']) {
    try {
      return execFileSync('git', ['merge-base', ref, 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {}
  }
  return null;
}

try {
  pnpm('e2e:smoke');
  const base = forkPoint();
  // --no-deps: not every @serial test as well (the serial project is the teardown of the
  // parallel one, in playwright.config.ts); a changed @serial test still runs.
  if (base) pnpm('e2e', `--only-changed=${base}`, '--grep-invert', '@smoke', '--no-deps', '--pass-with-no-tests');
} catch (error) {
  process.exit((error as { status?: number }).status ?? 1);
}
