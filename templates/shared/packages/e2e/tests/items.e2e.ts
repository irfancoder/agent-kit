import { expect, test } from '@playwright/test';

test('a user adds an item and sees it in the list', { tag: '@smoke' }, async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Items', exact: true })).toBeVisible();

  const name = `Groceries ${Date.now()}`;
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
  await page.getByRole('button', { name: 'Add item', exact: true }).click();

  await expect(page.getByRole('list', { name: 'Items', exact: true })).toContainText(name);
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('');
});
