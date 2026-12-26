import { test, expect, type Page } from '@playwright/test';

// The recipes that pour themselves. Run after all other tests (see
// playwright.config.ts).
// The 3D scene sizes its canvas with the first frame. Generous, because
// without a graphics card (CI) the browser draws 3D in software.
const IN_3D = { timeout: 15_000 };
const drawn = (page: Page, message: string) =>
  expect.poll(() => page.locator('[data-stage] canvas').evaluate((c: HTMLCanvasElement) => c.width === c.clientWidth), { message, ...IN_3D }).toBe(true);

for (const width of [390, 1280]) {
  test(`a recipe pours itself as you scroll, and back (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const step = (i: number) => page.locator('[data-stage] svg').evaluate((svg, n) => Number((svg as SVGElement).style.getPropertyValue(`--t${n}`)), i);
    for (const path of ['/scm/drinks/filterccino/', '/scm/sk/brew-methods/v60/']) {
      await page.goto(path);
      await drawn(page, path);
      const steps = page.locator('[data-build] li');
      const last = (await steps.count()) - 1;
      expect(await step(0), path).toBeLessThan(0.5);
      expect(await step(last), path).toBe(0);
      await steps.nth(1).evaluate((li) => li.scrollIntoView({ block: 'end' }));
      await expect.poll(() => step(0), { message: path, ...IN_3D }).toBe(1);
      const stage = (await page.locator('[data-stage]').boundingBox())!;
      expect(stage.y, 'the drawing stays in view').toBeGreaterThanOrEqual(0);
      expect(stage.y + stage.height).toBeLessThanOrEqual(801);
      await page.locator('footer').scrollIntoViewIfNeeded();
      await expect.poll(() => step(last), { message: path, ...IN_3D }).toBe(1);
      await page.evaluate(() => scrollTo(0, 0));
      await expect.poll(() => step(last), { message: path, ...IN_3D }).toBe(0);
    }
  });
}

test('every recipe has a drawing', async ({ page }) => {
  test.slow();
  await page.goto('/scm/');
  const hrefs = await page.locator('footer a[href*="/drinks/"], footer a[href*="/brew-methods/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
  expect(hrefs.length).toBe(9);
  for (const href of hrefs) {
    await page.goto(href);
    await drawn(page, href);
    await expect(page.locator('[data-stage]'), href).toBeVisible();
  }
});

// Off ('') while a filter is rinsed, once a plunger goes in and in the fridge.
for (const [method, readings] of [
  ['v60', ['', 15, 30, 150, 250, 250]],
  ['aeropress', ['', 14, 200, '', '']],
  ['french-press', [30, 500, 500, 500, '']],
  ['cold-brew', [70, 1000, '', '', '']],
] as const) {
  test(`the scale weighs the coffee, then the water of each pour: ${method}`, async ({ page }) => {
    await page.goto(`/scm/brew-methods/${method}/`);
    const canvas = page.locator('[data-stage] canvas');
    await expect(canvas).toHaveAttribute('data-grams', /^0?$/, IN_3D);
    for (const [i, grams] of readings.entries()) {
      // The step's text a third of the way down: poured, the next not begun.
      await page.locator('[data-build] li').nth(i).evaluate((li) => {
        const box = li.getBoundingClientRect();
        scrollBy(0, box.top + box.height / 2 - innerHeight * 0.34);
      });
      await expect(canvas, `step ${i + 1}`).toHaveAttribute('data-grams', String(grams), IN_3D);
    }
  });
}

test('a recipe is still readable when its drawing cannot load', async ({ page }) => {
  await page.route('**/recipeScene*.js', (route) => route.abort());
  await page.goto('/scm/drinks/filterccino/');
  await expect(page.locator('[data-stage]')).toBeHidden();
  await expect(page.locator('[data-build] li')).toHaveText([/Brew filter coffee/, /Top with hot milk/]);
});

test('with reduced motion a recipe step is only ever done or not done', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/scm/drinks/filterccino/');
  const seen = await page.evaluate(async () => {
    const svg = document.querySelector<SVGElement>('[data-stage] svg')!;
    const values = new Set<number>();
    for (let y = 0; y < document.body.scrollHeight; y += 90) {
      scrollTo(0, y);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      values.add(Number(svg.style.getPropertyValue('--t0')));
    }
    return [...values].sort();
  });
  expect(seen).toEqual([0, 1]);
});
