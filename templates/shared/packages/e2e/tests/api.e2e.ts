import { Health } from '@kitapp/contracts';
import { expect, test } from '@playwright/test';
import * as v from 'valibot';

test('GET /healthz returns ok', { tag: '@smoke' }, async ({ request }) => {
  // The web server proxies /api/* to the api.
  const response = await request.get('/api/healthz');
  await expect(response).toBeOK();
  expect(v.parse(Health, await response.json())).toEqual({ ok: true });
});

test('GET /openapi.json describes the items routes', async ({ request }) => {
  const response = await request.get('/api/openapi.json');
  await expect(response).toBeOK();
  const doc = (await response.json()) as { paths: Record<string, unknown> };
  expect(Object.keys(doc.paths)).toEqual(
    expect.arrayContaining(['/healthz', '/items', '/items/{id}']),
  );
});
