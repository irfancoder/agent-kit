import { expect, test } from '../fixtures.ts';

test('a user adds an item and sees it in the list', { tag: '@smoke' }, async ({ page, uniqueName }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Items', exact: true })).toBeVisible();

  const name = uniqueName('Groceries');
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
  await page.getByRole('button', { name: 'Add item', exact: true }).click();

  // Other workers add items too: look for this one, never at the list's length.
  await expect(page.getByRole('list', { name: 'Items', exact: true }).getByText(name, { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('');
});
