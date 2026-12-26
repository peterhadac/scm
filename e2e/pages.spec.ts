import { test, expect, type Page } from '@playwright/test';

// The 3D scene sizes its canvas with the first frame. Generous, because
// without a graphics card (CI) the browser draws 3D in software.
const IN_3D = { timeout: 15_000 };
const drawn = (page: Page, message: string) =>
  expect.poll(() => page.locator('[data-stage] canvas').evaluate((c: HTMLCanvasElement) => c.width === c.clientWidth), { message, ...IN_3D }).toBe(true);

// Every page the header links to exists in both languages and fits a phone.
test('all pages in the menu load and fit a phone screen', async ({ page }) => {
  // Some 18 of them draw in 3D, which CI does in software.
  test.slow();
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
  const markers = page.locator('#roaster-map [data-town]');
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

test('this week counts each coffee once, and its headline matches the signpost', async ({ page }) => {
  for (const path of ['/scm/this-week/', '/scm/sk/this-week/']) {
    await page.goto(path);
    const headline = await page.locator('main h1').innerText();
    for (const side of ['cheaper', 'dearer']) {
      const hrefs = await page.locator(`section[aria-labelledby="${side}"] li a`).evaluateAll((as) => as.map((a) => a.getAttribute('href')));
      expect(new Set(hrefs).size, `${path} ${side}`).toBe(hrefs.length);
      // An out-of-date digest puts its counts in a line below the headline.
      if (hrefs.length && /\d+ (cheaper|dearer)|(Zlacnené|zdražené): \d+/.test(headline)) {
        expect(headline.match(/\d+/g)!.map(Number)).toContain(hrefs.length);
      }
    }
  }
});

test('the header fits phones and laptops', async ({ page }) => {
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ['/scm/stats/', '/scm/sk/stats/']) {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      const spill = await page.locator('header > div').evaluate((bar) => bar.lastElementChild!.getBoundingClientRect().right - bar.getBoundingClientRect().right);
      expect(spill, `${width}px ${path}`).toBeLessThanOrEqual(0.5);
    }
  }
});

test('the header search finds coffees, countries and guides on any page', async ({ page }) => {
  await page.goto('/scm/sk/brew-methods/v60/');
  await expect(page.locator('astro-island[client="load"]').first()).not.toHaveAttribute('ssr', '');
  const search = page.getByRole('dialog').getByRole('combobox');
  // The shortcut starts working a moment after hydration.
  await expect(async () => {
    await page.keyboard.press('ControlOrMeta+k');
    await expect(search).toBeVisible({ timeout: 2000 });
  }).toPass();
  // Without diacritics, and only once the coffees have loaded.
  await search.fill('kolumbia');
  const options = page.getByRole('dialog').getByRole('option');
  await expect.poll(() => options.count()).toBeGreaterThan(1);
  await expect(options.first()).toContainText('Kolumbia');
  await search.press('Enter');
  await expect(page).toHaveURL(/\/scm\/sk\/origins\/colombia\/$/);
});

test('the header search still offers pages when the coffees fail to load', async ({ page }) => {
  await page.route('**/search.json', (route) => route.abort());
  await page.goto('/scm/');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('couldn’t be loaded');
  await page.getByRole('option', { name: 'Roaster map' }).click();
  await expect(page).toHaveURL(/\/scm\/map\/$/);
});

test('the brew timer follows the recipe, pauses and finishes', async ({ page }) => {
  await page.clock.install();
  await page.goto('/scm/brew-methods/v60/');
  const timer = page.locator('section[aria-labelledby="timer"]');
  await timer.scrollIntoViewIfNeeded();
  await expect(page.locator('astro-island', { has: timer })).not.toHaveAttribute('ssr', '');
  const current = timer.locator('[aria-current="step"]');
  await timer.getByRole('button', { name: '2', exact: true }).click();
  await expect(timer).toContainText('18 g coffee, 300 g water');
  await expect(current).toContainText('add 18 g of coffee');
  // From here time moves only with runFor, however slow the machine is.
  await page.clock.pauseAt(Date.now() + 60_000);
  await timer.getByRole('button', { name: 'Start timer' }).click();
  await expect(timer.getByRole('button', { name: '1', exact: true })).toBeDisabled();
  await page.clock.runFor(50_000);
  await expect(timer.getByRole('timer')).toHaveText('0:50');
  await expect(timer.getByRole('status')).toHaveText('Pour slowly to 180 g');
  await expect(current).toContainText('(180 g) in slow circles');
  // 36 g from the bloom, plus 5 s of the 30 s pour up to 180 g.
  await expect(timer).toContainText('Water: 60 / 300 g');
  await timer.getByRole('button', { name: 'Pause' }).click();
  await page.clock.runFor(60_000);
  await expect(timer.getByRole('timer')).toHaveText('0:50');
  await timer.getByRole('button', { name: 'Resume' }).click();
  await page.clock.runFor(200_000);
  await expect(timer.getByRole('timer')).toHaveText('3:30');
  const water = timer.locator('[data-water]');
  await expect(timer).toContainText('Water: 300 / 300 g');
  await expect(water).toHaveCSS('clip-path', 'inset(10% 0px 0px)');
  await timer.getByRole('button', { name: 'Reset' }).click();
  await expect(timer.getByRole('timer')).toHaveText('0:00');
  await expect(water).toHaveCSS('clip-path', 'inset(100% 0px 0px)');
});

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

for (const [path, name, trail, hrefs] of [
  ['/scm/origins/colombia/', 'Breadcrumb', ['Home', 'Roasted coffee', 'By origin', 'Colombia'], ['/scm/', '/scm/coffees/', '/scm/origins/']],
  ['/scm/sk/coffees/filter/', 'Omrvinková navigácia', ['Úvod', 'Pražená káva', 'Kávy na filter'], ['/scm/sk/', '/scm/sk/coffees/']],
  ['/scm/brew-methods/v60/', 'Breadcrumb', ['Home', 'Brew Methods', 'V60'], ['/scm/']],
  ['/scm/coffees/', 'Breadcrumb', ['Home', 'Roasted coffee'], ['/scm/']],
  ['/scm/stats/', 'Breadcrumb', ['Home', 'What’s in the catalogue'], ['/scm/']],
] as [string, string, string[], string[]][]) {
  test(`the breadcrumb leads back up from ${path}`, async ({ page }) => {
    await page.goto(path);
    const crumbs = page.getByRole('navigation', { name });
    await expect(crumbs.getByRole('listitem')).toHaveText(trail);
    expect(await crumbs.getByRole('link').evaluateAll((as) => as.map((a) => a.getAttribute('href')))).toEqual(hrefs);
    await expect(crumbs.locator('[aria-current="page"]')).toHaveText(trail.at(-1)!);
  });
}

test('the footer links to every page in the menu', async ({ page }) => {
  await page.goto('/scm/sk/');
  await expect(page.locator('astro-island[client="load"]').first()).not.toHaveAttribute('ssr', '');
  const hrefs = (nav: import('@playwright/test').Locator) =>
    nav.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href')).sort());
  const footer = await hrefs(page.locator('footer nav'));
  await page.locator('header').getByRole('button', { name: 'Menu' }).click();
  expect(footer).toEqual(await hrefs(page.getByRole('navigation', { name: 'Menu' })));
});

test('the filter recipe follows the three choices', async ({ page }) => {
  await page.goto('/scm/filter-recipe/');
  const recipe = page.getByRole('region', { name: 'Your V60 recipe' });
  await expect(recipe.getByRole('status')).toHaveText('95 °C, 660 µm, 15 g : 240 g');
  await expect(page.locator('astro-island', { has: recipe })).not.toHaveAttribute('ssr', '');
  await page.getByRole('radio', { name: /^Full/ }).click();
  await page.getByRole('radio', { name: /^Dark/ }).click();
  await page.getByRole('radio', { name: 'natural' }).click();
  await expect(recipe.getByRole('status')).toHaveText('85 °C, 750 µm, 15 g : 225 g');
  await expect(page.getByRole('heading', { name: 'Natural filter coffees' })).toBeVisible();
  // The pours always add up to the water.
  const pours = await recipe.getByRole('listitem').allTextContents();
  expect(pours.reduce((sum, p) => sum + parseInt(p, 10), 0)).toBe(225);
  // One fixed amount here, so the timer has steps but no cup choice.
  const timer = page.getByRole('region', { name: 'Brew along' });
  await expect(timer.locator('[aria-current="step"]')).toContainText('add 15 g of coffee');
  await expect(timer.getByText('How many cups?')).toHaveCount(0);
});
