// test and expect for every e2e test: import them from here, not from @playwright/test.
// Tests run in parallel on one database, so each one names the records it makes with
// uniqueName() and checks only those, never how many rows a list holds.
import { test as base } from '@playwright/test';

export { expect } from '@playwright/test';

let made = 0;

export const test = base.extend<{ uniqueName: (label: string) => string }, { workerTag: string }>({
  // This worker's tag, w0 to w<workers - 1>. No two workers running at once share one.
  // Playwright reads a fixture's dependencies from its first parameter, so it's `{}`.
  workerTag: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use, workerInfo) => use(`w${workerInfo.parallelIndex}`),
    { scope: 'worker' },
  ],
  // uniqueName('Groceries') -> 'Groceries w2-1765012345678-1': unique across workers,
  // runs and calls, and still says what the record is in a failure's screenshot.
  uniqueName: async ({ workerTag }, use) =>
    use((label) => `${label} ${workerTag}-${Date.now()}-${++made}`),
});
