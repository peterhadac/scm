import { test, expect, type Page } from '@playwright/test';
import { packRows, type PackData } from '../src/lib/coffeeTable';

// These tests check how the table looks, so they show the same coffees every day.
// coffee-table.spec.ts tests the table with the real data.
const today = new Date().toISOString().slice(0, 10);
const pack = (name: string, price: number, weight: number, over: Partial<PackData> = {}): PackData => ({
  name, price, weight, url: `https://example.com/${encodeURIComponent(name)}`, roaster: 'Goriffee', origin: 'Blend', blendComposition: '',
  process: '', decaf: false, stock: null, roast: 'espresso', variant: '', lastSeen: today, since: null, moved: null, priceUnclear: false, best: false, set: false,
  ...over,
});
// A roaster each, so that the list shows them all, and one more of the first roaster's.
const PACKS = [
  pack('Pracovná šichta 50/50', 18, 1000, { blendComposition: 'Brazil + Vietnam', best: true }),
  pack('Pracovná šichta 50/50', 6, 250, { blendComposition: 'Brazil + Vietnam' }),
  pack('Office Blend with a Name on Two Lines', 27, 1500, { roaster: 'Zlaté Zrnko', best: true }),
  pack('Brazil Santos', 19, 1000, { roaster: 'Incuple', origin: 'Brazil', process: 'natural' }),
  pack('Colombia Huila Decaf', 10, 250, { roaster: 'Spojka Roastery', origin: 'Colombia', process: 'washed', decaf: true, roast: 'filter' }),
  pack('Costa Rica Tarrazú', 12, 250, { roaster: 'Jungle Roastery', origin: 'Costa Rica', process: 'honey', stock: 'pre-order', roast: 'filter' }),
  pack('House Blend', 13, 250, { roaster: 'Urban Coffee', roast: 'not-stated' }),
  pack('Kenya Nyeri', 15, 250, { roaster: 'Lot Roastery', origin: 'Kenya', process: 'washed', roast: 'filter' }),
  pack('Kenya Nyeri Peaberry', 16, 250, { origin: 'Kenya', process: 'washed', roast: 'filter' }),
];
const summary = { coffees: 1900, roasters: 110, lastUpdated: today };
const ruler = { prices: '[1.8,1.8,1.9,4,4.8,5.2,6,9,12.4,14.9]', others: '[]', max: 15 };

async function openTable(page: Page, width: number, height: number) {
  await page.route('**/coffees/', async (route) => {
    const response = await route.fetch();
    // What the islands draw is in their props.
    const body = (await response.text()).replace(/ props="([^"]*)"/g, (_, text: string) => {
      const props = JSON.parse(text.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'));
      const replace = (key: string, fields: object) => {
        for (const [field, value] of Object.entries(fields)) if (props[key]) props[key][1][field] = [0, value];
      };
      replace('summary', summary);
      replace('ruler', ruler);
      if (props.packedRows) props.packedRows = [0, packRows(PACKS)];
      return ` props="${JSON.stringify(props).replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"`;
    });
    await route.fulfill({ response, body });
  });
  await page.setViewportSize({ width, height });
  const response = await page.goto('/coffees/', { waitUntil: 'domcontentloaded' });
  expect(response?.status()).toBeLessThan(400);
  await expect(page).toHaveURL(/\/coffees\/(?:\?.*)?(?:#.*)?$/);
  await expect(page.locator('#result-count')).not.toBeEmpty({ timeout: 30_000 });
}

test('coffee table default desktop view at 1440px', async ({ page }) => {
  await openTable(page, 1440, 900);
  await expect(page).toHaveScreenshot('coffee-table-default-desktop.png', {
    animations: 'disabled',
    maxDiffPixelRatio: 0.02,
  });
});

test('coffee table with an active filter at 1440px', async ({ page }) => {
  await openTable(page, 1440, 900);
  const initialCount = await page.locator('#result-count').innerText();
  await page.locator('#filter-origin').click();
  await page.locator('[data-slot="popover-content"][data-state="open"]').getByRole('option', { name: /^Blend/ }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#result-count')).not.toHaveText(initialCount);
  await expect(page).toHaveScreenshot('coffee-table-active-filter-desktop.png', {
    animations: 'disabled',
    maxDiffPixelRatio: 0.02,
  });
});

test('coffee table empty search state at 1440px', async ({ page }) => {
  await openTable(page, 1440, 900);
  await page.locator('#filter-search').fill('zzzz-no-such-coffee');
  const emptyState = page.locator('#empty-state');
  await expect(emptyState).toBeVisible();
  await expect(emptyState).toHaveScreenshot('coffee-table-empty-search-desktop.png', {
    animations: 'disabled',
    maxDiffPixelRatio: 0.02,
  });
});

test('coffee table mobile view at 375px', async ({ page }) => {
  await openTable(page, 375, 812);
  await expect(page).toHaveScreenshot('coffee-table-mobile.png', {
    animations: 'disabled',
    // Text drawn by macOS and Linux differs by 2% here.
    maxDiffPixelRatio: 0.03,
  });
});
