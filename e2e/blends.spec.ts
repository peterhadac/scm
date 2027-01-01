import { test, expect, type Page } from '@playwright/test';

// Blends have a page of their own, and are also on the page of their roast
// (issue #457): like Decaf, it is another way to look at the same coffees.

// Of every coffee: the table shows 15 a page until asked for all.
async function allRows(page: Page) {
  const count = page.locator('#result-count');
  await expect(count).not.toHaveText('', { timeout: 15_000 });
  const total = parseInt(await count.innerText(), 10);
  const rows = page.locator('#coffee-table tbody tr');
  const size = page.locator('#page-size');
  if (await size.count()) await size.selectOption({ index: 4 });
  await expect(rows).toHaveCount(total, { timeout: 15_000 });
  return rows.evaluateAll((trs) => trs.map((tr) => ({ ...(tr as HTMLElement).dataset })));
}
const rowOrigins = async (page: Page) => (await allRows(page)).map((r) => r.origin);

test('blends page shows only Blend rows', async ({ page }) => {
  await page.goto('/coffees/blends/?show=all');
  await expect(page.locator('#coffee-table')).toBeVisible();
  const origins = await rowOrigins(page);
  expect(origins.length).toBeGreaterThan(0);
  expect(origins.every((o) => o === 'Blend')).toBe(true);
});

for (const roast of ['filter', 'espresso']) {
  test(`the ${roast} pages show every ${roast} coffee, blends too, and no other roast`, async ({ page, request }) => {
    const { coffees } = (await (await request.get('/coffees.json')).json()) as { coffees: { url: string; roast_type: string | null }[] };
    const urls = new Set(coffees.filter((c) => c.roast_type === roast).map((c) => c.url));
    for (const path of [`/coffees/${roast}/?show=all`, `/sk/coffees/${roast}/?show=all`]) {
      await page.goto(path);
      const rows = await allRows(page);
      expect(rows).toHaveLength(urls.size);
      expect(rows.some((r) => r.origin === 'Blend')).toBe(true);
      expect(rows.every((r) => r.roast === roast)).toBe(true);
    }
  });
}

test('All page still includes blends and Slovak blends mirror renders', async ({ page }) => {
  await page.goto('/coffees/?show=all');
  await expect(page.locator('#coffee-table')).toBeVisible();
  expect((await rowOrigins(page)).includes('Blend')).toBe(true);

  await page.goto('/sk/coffees/blends/?show=all');
  await expect(page.locator('#coffee-table')).toBeVisible();
  const skOrigins = await rowOrigins(page);
  expect(skOrigins.length).toBeGreaterThan(0);
  expect(skOrigins.every((o) => o === 'Blend')).toBe(true);
});
