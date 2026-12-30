import { test, expect, type Page } from '@playwright/test';

async function openTable(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.addInitScript(() => {
    localStorage.setItem('scm-lang', 'en');
  });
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
  // By name: which origin comes first changes with the day's data.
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
    maxDiffPixelRatio: 0.08,
  });
});
