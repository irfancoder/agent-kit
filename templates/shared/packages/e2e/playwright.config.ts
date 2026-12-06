import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// This checkout's .env: its web port, and the ports and database serve.sh starts the app
// on. scripts/env.ts writes it in a new worktree; only the runner calls it, since the
// test workers load this file too.
const root = join(import.meta.dirname, '../..');
if (!process.env.TEST_WORKER_INDEX) execFileSync(process.execPath, ['scripts/env.ts'], { cwd: root, stdio: 'inherit' });
process.loadEnvFile(join(root, '.env'));
const url = `http://127.0.0.1:${process.env.WEB_PORT ?? 3000}`;

export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.e2e.ts',
  // Tests run in parallel on one database: each works on records it names itself
  // (fixtures.ts) and never counts what a list holds. A test that changes global state
  // is tagged @serial and runs in the serial project below.
  fullyParallel: true,
  workers: Number(process.env.PW_WORKERS) || 4,
  forbidOnly: true,
  // A flaky test is a bug to fix, not to retry.
  retries: 0,
  timeout: 60_000,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: url,
    viewport: { width: 1280, height: 800 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    // The @serial tests are this project's teardown: they run one at a time, after it,
    // so nothing else runs while one changes global state. A teardown ignores the run's
    // file and --grep filters, so a scoped run (a file, @smoke) runs every @serial test
    // too, unless it passes --no-deps, as pre-push does. Running only a @serial test's
    // file runs only the serial project. (As a dependency instead, a @serial test's file
    // on its own would run every other test first.)
    { name: 'parallel', grepInvert: /@serial/, teardown: 'serial' },
    { name: 'serial', grep: /@serial/, workers: 1 },
  ],
  webServer: {
    // Reuses the app this checkout already runs (pnpm dev, or init.sh) when it answers.
    // Otherwise serve.sh builds the web app and serves it with the api, on .env's ports
    // and database, and Playwright stops it when the run ends.
    command: './scripts/serve.sh',
    url: `${url}/api/healthz`,
    reuseExistingServer: true,
    timeout: 180_000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
  },
});
