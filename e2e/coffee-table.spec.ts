import { test, expect, type Page } from '@playwright/test';

// Smoke tests for the coffee table's client-side logic (issue #43):
// filtering, sorting and i18n in CoffeeTableIsland.tsx (the hydrated shadcn
// island behind CoffeeTable.astro). Runs against the real built site
// (real data/products.yaml), so assertions avoid exact counts/values and
// check invariants instead.

const visibleRows = (page: Page) =>
  page.locator('#coffee-table tbody tr:not([hidden])');

async function openFilters(page: Page) {
  // The filter selects live inside a shadcn Popover, mounted on open.
  await page.locator('#filters-toggle').click();
  await expect(page.locator('#filter-origin')).toBeVisible();
}

async function gotoTable(page: Page, path: string) {
  await page.goto(path);
  // #result-count is filled only once the island has hydrated: clicking or
  // selecting before that would hit server HTML with no handlers yet.
  await expect(page.locator('#result-count')).not.toHaveText('');
}

test('table renders rows from products.yaml', async ({ page }) => {
  await gotoTable(page, '/scm/coffees/');
  await expect(page.locator('#coffee-table')).toBeVisible();
  expect(await visibleRows(page).count()).toBeGreaterThan(0);
});

test('origin filter narrows rows to the selected origin only', async ({ page }) => {
  await gotoTable(page, '/scm/coffees/');
  const total = await visibleRows(page).count();
  await openFilters(page);

  const originSelect = page.locator('#filter-origin');
  // Option values are the rows' canonical data-origin keys.
  const firstOrigin = await originSelect
    .locator('option:not([value=""])')
    .first()
    .getAttribute('value');
  expect(firstOrigin).toBeTruthy();
  await originSelect.selectOption(firstOrigin!);

  const rows = visibleRows(page);
  const filtered = await rows.count();
  expect(filtered).toBeGreaterThan(0);
  expect(filtered).toBeLessThanOrEqual(total);
  for (const origin of await rows.evaluateAll((trs) => trs.map((tr) => (tr as HTMLElement).dataset.origin))) {
    expect(origin).toBe(firstOrigin);
  }
});

test('table defaults to best value per 100 g, and the price header sorts and flips', async ({ page }) => {
  await gotoTable(page, '/scm/coffees/');
  const column = (attr: 'price' | 'per100g') =>
    visibleRows(page).evaluateAll(
      (trs, a) => trs.map((tr) => (tr as HTMLElement).dataset[a as string] || ''),
      attr,
    );
  const ascending = (xs: number[]) => xs.every((x, i) => i === 0 || xs[i - 1] <= x);
  const descending = (xs: number[]) => xs.every((x, i) => i === 0 || xs[i - 1] >= x);

  // Default: €/100 g ascending. Rows without a weight (no per-100 g value)
  // are pinned to the bottom, so only the valued prefix must be ordered.
  const initial = await column('per100g');
  const valued = initial.filter(Boolean).map(Number);
  expect(valued.length).toBeGreaterThan(0);
  expect(initial.slice(0, valued.length).every(Boolean)).toBe(true);
  expect(ascending(valued)).toBe(true);

  // Clicking Price sorts by sticker price ascending…
  const priceHeader = page.locator('button[data-sort="price"]');
  await priceHeader.click();
  expect(ascending((await column('price')).map(Number))).toBe(true);

  // …and clicking it again flips to descending.
  await priceHeader.click();
  expect(descending((await column('price')).map(Number))).toBe(true);
});

test('Slovak locale renders the table and filters still match on English keys', async ({ page }) => {
  await gotoTable(page, '/scm/sk/coffees/');
  await expect(page.locator('#coffee-table')).toBeVisible();
  expect(await visibleRows(page).count()).toBeGreaterThan(0);

  await openFilters(page);
  const originSelect = page.locator('#filter-origin');
  const firstOrigin = await originSelect
    .locator('option:not([value=""])')
    .first()
    .getAttribute('value');
  expect(firstOrigin).toBeTruthy();
  await originSelect.selectOption(firstOrigin!);

  const rows = visibleRows(page);
  expect(await rows.count()).toBeGreaterThan(0);
  // The option VALUE stays the canonical English key from products.yaml
  // even on /sk — switching language must never change which rows match.
  for (const origin of await rows.evaluateAll((trs) => trs.map((tr) => (tr as HTMLElement).dataset.origin))) {
    expect(origin).toBe(firstOrigin);
  }
});

test('applied filters show as chips that remove their filter', async ({ page }) => {
  await gotoTable(page, '/scm/coffees/');
  const total = await visibleRows(page).count();
  await openFilters(page);
  const originSelect = page.locator('#filter-origin');
  const firstOrigin = await originSelect.locator('option:not([value=""])').first().getAttribute('value');
  await originSelect.selectOption(firstOrigin!);
  await page.keyboard.press('Escape');

  const chips = page.getByRole('list', { name: 'Active filters' }).getByRole('button');
  await expect(chips).toHaveCount(1);
  expect(await visibleRows(page).count()).toBeLessThan(total);

  await chips.first().click();
  await expect(chips).toHaveCount(0);
  await expect(visibleRows(page)).toHaveCount(total);
});

test('a search with no matches says what was searched and offers a way back', async ({ page }) => {
  await gotoTable(page, '/scm/coffees/');
  await page.locator('#filter-search').fill('zzzz-no-such-coffee');
  const empty = page.locator('#empty-state');
  await expect(empty).toContainText('zzzz-no-such-coffee');
  await empty.getByRole('button').click();
  await expect(page.locator('#filter-search')).toHaveValue('');
  await expect(visibleRows(page).first()).toBeVisible();
});

test('decaf page lists decaffeinated coffees of any roast type', async ({ page }) => {
  await gotoTable(page, '/scm/coffees/decaf/');
  const rows = await visibleRows(page).count();
  expect(rows).toBeGreaterThan(0);
  await expect(page.locator('#coffee-table .ct-decaf-tag')).toHaveCount(rows);
});

test('sorting glides the rows, but not under reduced motion', async ({ page }) => {
  const runningAfterSort = () =>
    page.evaluate(() => {
      document.querySelector<HTMLElement>('button[data-sort="name"]')!.click();
      return new Promise<number>((resolve) =>
        requestAnimationFrame(() =>
          resolve(
            document
              .querySelector('#coffee-table tbody')!
              .getAnimations({ subtree: true })
              .filter((a) => !(a instanceof CSSTransition)).length,
          ),
        ),
      );
    });
  await gotoTable(page, '/scm/coffees/decaf/');
  expect(await runningAfterSort()).toBeGreaterThan(0);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await gotoTable(page, '/scm/coffees/decaf/');
  expect(await runningAfterSort()).toBe(0);
});

test('the Ko-fi button makes way for an open sheet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoTable(page, '/scm/coffees/');
  // A stand-in with the widget's id prefix, so the test needs no third party.
  await page.evaluate(() => {
    const widget = document.createElement('div');
    widget.id = 'kofi-widget-overlay-e2e';
    widget.textContent = 'Donate';
    document.body.append(widget);
  });
  const widget = page.locator('#kofi-widget-overlay-e2e');
  await expect(widget).toBeVisible();
  await openFilters(page);
  await expect(widget).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(widget).toBeVisible();
});
