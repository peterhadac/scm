import { test, expect } from '@playwright/test';

test('every town on the homepage map leads to its entry on the roaster map', async ({ page }) => {
  await page.goto('/');
  const hrefs = await page.locator('a.town').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
  expect(hrefs.length).toBeGreaterThan(0);
  await page.goto('/map/');
  for (const href of hrefs) {
    await expect(page.locator(`[id="${href.split('#')[1]}"]`)).toBeVisible();
  }
});

test('walking the ridge goes from the cheapest coffee to the dearest', async ({ page }) => {
  await page.goto('/');
  const slider = page.getByRole('slider');
  // The thumb is hidden until the ridge hydrates, so scroll to its track.
  await page.locator('[data-slot="slider"]').scrollIntoViewIfNeeded();
  // Hydrated once visible: until then keys do nothing.
  await expect(page.locator('astro-island[client="visible"]')).not.toHaveAttribute('ssr', '');
  const price = async () => Number((await slider.getAttribute('aria-valuetext'))!.match(/[\d.]+/)![0]);
  await slider.press('Home');
  const lowest = await price();
  await slider.press('ArrowRight');
  expect(await price()).toBeGreaterThanOrEqual(lowest);
  await slider.press('End');
  expect(await price()).toBeGreaterThan(lowest);
  // The ridge is bags of beans: a capsule would fake the summit.
  expect(await slider.getAttribute('aria-valuetext')).not.toMatch(/[ck]apsul|nespresso/i);
});
