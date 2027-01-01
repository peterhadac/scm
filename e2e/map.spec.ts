import { test, expect } from '@playwright/test';
import { CITY_COORDS } from '@/lib/mapData';

// The roaster map (issue #59): one numbered dot per town over OpenFreeMap
// tiles. The dots don't wait for the tiles, so this needs no network.

for (const [path, width] of [['/map/', 1280], ['/sk/map/', 390]] as const) {
  test(`every town is on the map with its number of roasters: ${path}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(path);
    const dots = page.locator('#roaster-map [data-town]');
    const groups = page.locator('#roaster-map [data-group]');
    await expect(dots.first()).toBeVisible();
    if (width < 500) {
      // From afar near towns share a dot, big enough to tap, and none is lost.
      const all = page.locator('#roaster-map').locator('[data-town], [data-group]');
      const seen = await all.evaluateAll((els) =>
        els.map((el) => ({ towns: Number(el.getAttribute('data-group') ?? 1), roasters: Number(el.textContent), width: el.getBoundingClientRect().width })),
      );
      const total = (key: 'towns' | 'roasters') => seen.reduce((sum, dot) => sum + dot[key], 0);
      expect(total('towns')).toBe(await page.locator('main li[id]').count());
      expect(total('roasters')).toBe(await page.locator('main li[id] li').count());
      expect(Math.min(...seen.map((dot) => dot.width))).toBeGreaterThanOrEqual(24);
      // A group opens into its towns, and focus stays on the biggest.
      await page.getByRole('button', { name: /^Bratislava a okolie: .*, priblížiť$/ }).press('Enter');
      await expect(page.locator('[data-town="Bratislava"]')).toBeFocused();
    }
    await expect(groups).toHaveCount(0);
    const onMap = await dots.evaluateAll((els) => els.map((el) => [el.getAttribute('data-town'), Number(el.textContent)]));
    const inList = await page.locator('main li[id]').evaluateAll((els) =>
      els.map((el) => [el.querySelector('h2')!.textContent, el.querySelectorAll('li').length]),
    );
    expect(onMap.length).toBeGreaterThan(50);
    const byName = ([a]: (string | number | null)[], [b]: (string | number | null)[]) => String(a).localeCompare(String(b), 'sk');
    expect([...onMap].sort(byName)).toEqual([...inList].sort(byName));
    // The Tab key moves from west to east.
    const lngs = onMap.map(([town]) => CITY_COORDS[town as string].lng);
    expect(lngs).toEqual([...lngs].sort((a, b) => a - b));

    // No dot hides another.
    const boxes = await dots.evaluateAll((els) =>
      els.map((el) => { const b = el.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, r: b.width / 2 }; }),
    );
    const overlaps = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r - 1));
    expect(overlaps).toEqual([]);
    // No town is missing from CITY_COORDS.
    await expect(page.getByText(/Not on the map yet|Zatiaľ nie sú na mape/)).toHaveCount(0);
  });
}

test('a town opens its roasters, tracked or not', async ({ page }) => {
  await page.goto('/map/#banska-bystrica');
  const banskaBystrica = page.locator('#banska-bystrica li').filter({ hasText: 'BARZZUZ' });
  await expect(banskaBystrica).toContainText('doesn’t allow price tracking');

  await page.getByRole('button', { name: /^Bratislava: \d+ roasters$/ }).press('Enter');
  const popup = page.getByRole('dialog', { name: 'Bratislava' });
  await expect(popup.getByRole('listitem').filter({ hasText: 'Goriffee' })).toContainText('coffee');
  await expect(popup.getByRole('listitem').filter({ hasText: 'Power Coffee' })).toContainText('No price tracking');
  await expect(popup.getByRole('link', { name: 'Power Coffee' })).toHaveAttribute('href', /powercoffee/);
  await page.keyboard.press('Escape');
  await expect(popup).toBeHidden();
});

test('the map says why prices aren’t tracked in Slovak too', async ({ page }) => {
  await page.goto('/sk/map/#banska-bystrica');
  const banskaBystrica = page.locator('#banska-bystrica li').filter({ hasText: 'BARZZUZ' });
  await expect(banskaBystrica).toContainText('Obchod nepovoľuje sledovanie cien');

  await page.locator('#roaster-map [data-town="Bratislava"]').press('Enter');
  const popup = page.getByRole('dialog', { name: 'Bratislava' });
  await expect(popup.getByRole('listitem').filter({ hasText: 'Power Coffee' })).toContainText('Bez sledovania cien');
});

for (const path of ['/map/', '/sk/map/']) {
  test(`the towns are listed from A to Z: ${path}`, async ({ page }) => {
    await page.goto(path);
    const towns = await page.locator('main li[id] h2').allTextContents();
    expect(towns.length).toBeGreaterThan(1);
    expect(towns).toEqual([...towns].sort((a, b) => a.localeCompare(b, 'sk')));
  });
}

test('the towns are folded, but for the one a link names', async ({ page }) => {
  await page.goto('/map/#nitra');
  await expect(page.locator('main li[id] > details[open]')).toHaveCount(1);
  await expect(page.locator('#nitra')).toBeInViewport();
  await page.evaluate(() => (location.hash = '#kosice'));
  await expect(page.locator('#kosice > details')).toHaveAttribute('open', '');
});
