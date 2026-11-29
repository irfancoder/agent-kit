import { execFileSync } from 'node:child_process';
import { defineConfig, devices } from '@playwright/test';

// Free ports for this run's web, api and (Workers variants) inspector, held open
// together so none repeats. Picked once, in the runner; the test workers load this
// file too and get them through the environment. String(): Playwright sets
// FORCE_COLOR, which would colour a printed number.
const pick = `const n = require('net');
Promise.all([0, 0, 0].map(() => new Promise((done) => { const s = n.createServer().listen(0, '127.0.0.1', () => done(s)); })))
  .then((servers) => { console.log(servers.map((s) => String(s.address().port)).join(' ')); servers.forEach((s) => s.close()); });`;
process.env.E2E_PORTS ??= execFileSync(process.execPath, ['-e', pick]).toString().trim();
const [web = '', api = '', inspector = ''] = process.env.E2E_PORTS.split(' ');
const url = `http://127.0.0.1:${web}`;

export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.e2e.ts',
  // Tests share one database, reset by serve.sh at the start of each run.
  workers: 1,
  forbidOnly: true,
  timeout: 60_000,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: url,
    viewport: { width: 1280, height: 800 },
    trace: 'retain-on-failure',
  },
  webServer: {
    // A fresh database, the api and the web dev server; stopped when the run ends.
    command: './scripts/serve.sh',
    env: { E2E_WEB_PORT: web, E2E_API_PORT: api, E2E_INSPECTOR_PORT: inspector },
    url: `${url}/api/healthz`,
    timeout: 120_000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
  },
});
