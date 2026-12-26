import { test, expect } from '@playwright/test';

// The roaster map (issue #59): one numbered dot per town over OpenFreeMap
// tiles. The dots don't wait for the tiles, so this needs no network.

for (const [path, width] of [['/scm/map/', 1280], ['/scm/sk/map/', 390]] as const) {
  test(`every town has one dot with its number of roasters: ${path}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(path);
    const dots = page.locator('#roaster-map [data-town]');
    await expect(dots.first()).toBeVisible();
    const onMap = await dots.evaluateAll((els) => els.map((el) => [el.getAttribute('data-town'), Number(el.textContent)]));
    const inList = await page.locator('main li[id]').evaluateAll((els) =>
      els.map((el) => [el.querySelector('h2')!.textContent, el.querySelectorAll('li').length]),
    );
    expect(onMap.length).toBeGreaterThan(50);
    expect(onMap).toEqual(inList);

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

test('a town opens its roasters, scraped or not', async ({ page }) => {
  await page.goto('/scm/map/');
  await page.getByRole('button', { name: /^Bratislava: \d+ roasters$/ }).press('Enter');
  const popup = page.getByRole('dialog', { name: 'Bratislava' });
  await expect(popup.getByRole('listitem').filter({ hasText: 'Goriffee' })).toContainText('coffee');
  await expect(popup.getByRole('listitem').filter({ hasText: 'Kavala' })).toContainText('Not tracked');
  await expect(popup.getByRole('link', { name: 'Kavala' })).toHaveAttribute('href', /kavala/);
  await page.keyboard.press('Escape');
  await expect(popup).toBeHidden();
});
