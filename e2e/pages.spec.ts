import { test, expect } from '@playwright/test';

// Every page the header links to exists in both languages and fits a phone.
test('all pages in the menu load and fit a phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  for (const home of ['/scm/', '/scm/sk/']) {
    await page.goto(home);
    await expect(page.locator('astro-island[client="load"]').first()).not.toHaveAttribute('ssr', '');
    await page.locator('header').getByRole('button', { name: 'Menu' }).click();
    const hrefs = await page.getByRole('navigation', { name: 'Menu' }).locator('a[href^="/scm/"]:not(.lang-switch)').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
    expect(hrefs.length).toBeGreaterThan(15);
    for (const href of hrefs) {
      const response = await page.goto(href);
      expect(response?.status(), href).toBe(200);
      await expect(page.locator('main h1'), href).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), href).toBeLessThanOrEqual(0);
    }
  }
});

test('the roaster map opens with every town in view on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/scm/map/');
  const map = (await page.locator('#roaster-map').boundingBox())!;
  const markers = page.locator('.leaflet-interactive');
  await expect(markers.first()).toBeVisible();
  for (const marker of await markers.all()) {
    const box = (await marker.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(map.x);
    expect(box.x + box.width).toBeLessThanOrEqual(map.x + map.width);
  }
});

test('the floating donate button never covers the page', async ({ page }) => {
  // A stand-in for the third-party widget that records whether it is drawn.
  await page.route(/ko-fi\.com\/cdn/, (route) =>
    route.fulfill({ contentType: 'text/javascript', body: 'window.drawn=0;window.kofiWidgetOverlay={draw(){window.drawn++}}' }),
  );
  for (const [width, drawn] of [[390, 0], [1440, 0], [1600, 1]]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/scm/coffees/', { waitUntil: 'load' });
    expect(await page.evaluate(() => (window as unknown as { drawn: number }).drawn), `${width}px`).toBe(drawn);
    await expect(page.locator('footer a[href*="ko-fi.com"]')).toBeVisible();
  }
});

test('on a phone the origins map shows every country without scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/scm/origins/');
  const countries = page.locator('main svg a');
  expect(await countries.count()).toBeGreaterThan(10);
  for (const country of await countries.all()) {
    const box = (await country.boundingBox())!;
    expect(box.x + box.width / 2).toBeGreaterThan(0);
    expect(box.x + box.width / 2).toBeLessThan(390);
  }
});

test('on a phone the homepage map is one link to the roaster map', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/scm/');
  await page.locator('main svg path').first().click({ force: true });
  await expect(page).toHaveURL(/\/scm\/map\/$/);
});
