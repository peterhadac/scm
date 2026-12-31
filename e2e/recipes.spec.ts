import { test, expect, type Page } from '@playwright/test';

// The 3D drawings: the recipes that pour themselves and the signpost. Run after all other tests (see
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
    for (const path of ['/drinks/filterccino/', '/sk/brew-methods/v60/']) {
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

test('the signpost loads no Cyrillic or Greek fonts', async ({ page }) => {
  const fonts: string[] = [];
  page.on('request', (request) => request.resourceType() === 'font' && fonts.push(request.url()));
  for (const path of ['/', '/sk/']) {
    await page.goto(path);
    await page.locator('[data-signs]').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await expect(page.locator('[data-signs][data-drawn]'), path).toBeVisible(IN_3D);
    expect(fonts.join(), path).toContain('latin');
    expect(fonts.filter((url) => /cyrillic|greek/.test(url)), path).toEqual([]);
  }
});

test('the homepage signpost is drawn in 3D, with real links on its plates', async ({ page }) => {
  await page.goto('/');
  const signs = page.getByRole('region', { name: 'Which way?' });
  await expect(signs.getByRole('link')).toHaveCount(4);
  await page.locator('[data-signs]').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await expect(page.locator('[data-signs][data-drawn]')).toBeVisible(IN_3D);
  const boxes = () => signs.getByRole('link').evaluateAll((as) => as.map((a) => a.getBoundingClientRect()).map(({ width, height, top }) => ({ width, height, top })));
  await expect.poll(async () => (await boxes()).every((b) => b.width > 200 && b.height > 40), IN_3D).toBe(true);
  // One above the other, in the order they are read.
  const tops = (await boxes()).map((b) => b.top);
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  await signs.getByRole('link', { name: /^Espresso/ }).click();
  await expect(page).toHaveURL(/\/coffees\/espresso\/$/);
});

test('every recipe has a drawing', async ({ page }) => {
  test.slow();
  await page.goto('/');
  const hrefs = await page.locator('footer a[href*="/drinks/"], footer a[href*="/brew-methods/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!).filter((href) => !/\/(drinks|brew-methods)\/$/.test(href)));
  expect(hrefs.length).toBe(9);
  for (const href of hrefs) {
    await page.goto(href);
    await drawn(page, href);
    await expect(page.locator('[data-stage]'), href).toBeVisible();
  }
});

// [grams, time] after each step. Both '' while the scale is off: during a
// rinse and in the fridge. No weight once a plunger goes in. The times are the
// brew timer's; cold brew has none.
for (const [method, readings] of [
  ['v60', [['', ''], ['15', '0:00'], ['30', '0:45'], ['150', '1:15'], ['250', '1:45'], ['250', '3:30']]],
  ['aeropress', [['', ''], ['14', '0:00'], ['200', '0:15'], ['', '2:00'], ['', '2:30']]],
  ['french-press', [['30', '0:00'], ['500', '4:00'], ['500', '5:00'], ['500', '9:00'], ['', '9:00']]],
  ['cold-brew', [['70', '0:00'], ['1000', '0:00'], ['', ''], ['', ''], ['', '']]],
] as const) {
  test(`the scale weighs the coffee, then weighs and times each pour: ${method}`, async ({ page }) => {
    await page.goto(`/brew-methods/${method}/`);
    const canvas = page.locator('[data-stage] canvas');
    await expect(canvas).toHaveAttribute('data-grams', /^0?$/, IN_3D);
    for (const [i, [grams, time]] of readings.entries()) {
      // The step's text a third of the way down: poured, the next not begun.
      await page.locator('[data-build] li').nth(i).evaluate((li) => {
        const box = li.getBoundingClientRect();
        scrollBy(0, box.top + box.height / 2 - innerHeight * 0.34);
      });
      await expect(canvas, `step ${i + 1}`).toHaveAttribute('data-grams', grams, IN_3D);
      await expect(canvas, `step ${i + 1}`).toHaveAttribute('data-time', time, IN_3D);
    }
  });
}

test('a recipe is still readable when its drawing cannot load', async ({ page }) => {
  await page.route('**/recipeScene*.js', (route) => route.abort());
  await page.goto('/drinks/filterccino/');
  await expect(page.locator('[data-stage]')).toBeHidden();
  await expect(page.locator('[data-build] li')).toHaveText([/Brew filter coffee/, /Top with hot milk/]);
});

test('with reduced motion a recipe step is only ever done or not done', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/drinks/filterccino/');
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
