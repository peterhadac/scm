import { mkdirSync, readdirSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { join, relative, sep } from 'node:path';

mkdirSync('/tmp/scm-667', { recursive: true });

function builtPageRoutes() {
  const routes: string[] = [];
  const visit = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const file = join(directory, entry.name);
      if (entry.isDirectory()) visit(file);
      else if (entry.name === 'index.html') {
        routes.push(`/${relative('dist', file).split(sep).join('/').replace(/index\.html$/, '')}`);
      }
    }
  };
  visit('dist');
  return routes.sort();
}

test('every page in a section\'s list has a picture', async ({ page }) => {
  for (const path of ['/drinks/', '/brew-methods/', '/knowledge/']) {
    await page.goto(path);
    const rows = page.locator('main ol > li');
    expect(await rows.count(), path).toBeGreaterThan(0);
    await expect(rows.filter({ hasNot: page.locator('img, svg') }), path).toHaveCount(0);
  }
});

// Every page the header links to exists in both languages and fits a phone.
test('all pages in the menu load and fit a phone screen', async ({ page }) => {
  // Some 18 of them draw in 3D, which CI does in software.
  test.slow();
  await page.setViewportSize({ width: 390, height: 800 });
  for (const home of ['/', '/sk/']) {
    await page.goto(home);
    await expect(page.locator('astro-island[client="load"]').first()).not.toHaveAttribute('ssr', '');
    await page.locator('header').getByRole('button', { name: 'Menu' }).click();
    const hrefs = await page.getByRole('navigation', { name: 'Menu' }).locator('a[href^="/"]:not(.lang-switch)').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
    expect(hrefs.length).toBeGreaterThan(15);
    for (const href of hrefs) {
      const response = await page.goto(href);
      expect(response?.status(), href).toBe(200);
      await expect(page.locator('main h1'), href).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), href).toBeLessThanOrEqual(0);
    }
  }
});

test('the roaster map keeps every whole town dot in view at phone and desktop widths', async ({ page }) => {
  const markers = page.locator('#roaster-map [data-town], #roaster-map [data-group]');
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/map/');
    await expect(markers.first()).toBeVisible();
    if (width === 390) {
      await page.waitForTimeout(1000);
      await page.locator('#roaster-map').screenshot({ path: '/tmp/scm-667/map-390-after.png' });
    }
    const map = (await page.locator('#roaster-map').boundingBox())!;
    for (const marker of await markers.all()) {
      const box = (await marker.boundingBox())!;
      // Keep a full 34-roaster dot radius clear of the map edge.
      expect(box.x, `${width}px dot left edge`).toBeGreaterThanOrEqual(map.x + 25);
      expect(box.x + box.width, `${width}px dot right edge`).toBeLessThanOrEqual(map.x + map.width - 25);
      expect(box.y, `${width}px dot top edge`).toBeGreaterThanOrEqual(map.y + 25);
      expect(box.y + box.height, `${width}px dot bottom edge`).toBeLessThanOrEqual(map.y + map.height - 25);
    }
    if (width === 390) {
      await page.getByRole('button', { name: /Theme:/ }).click();
      await page.getByRole('menuitemradio', { name: 'Dark' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await page.waitForTimeout(1000);
      await page.locator('#roaster-map').screenshot({ path: '/tmp/scm-667/map-390-after-dark.png' });
    }
  }
});

test('the Ko-fi link in the corner covers neither the table, the tip ribbon nor an open sheet', async ({ page }) => {
  for (const path of ['/coffees/', '/sk/coffees/']) {
    await page.setViewportSize({ width: 1535, height: 844 });
    await page.goto(path);
    await expect(page.locator('#result-count')).not.toHaveText('');
    const link = page.locator('[data-place="corner"]');
    await expect(link).toBeHidden();

    await page.setViewportSize({ width: 1536, height: 844 });
    await expect(link).toBeVisible();
    const box = (await link.boundingBox())!;
    expect(box.x + box.width, path).toBeLessThan((await page.locator('#table-wrap').boundingBox())!.x);
    const onTop = () => link.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    });
    expect(await onTop(), path).toBe(true);

    await page.locator('[data-place="ribbon"]').evaluate((el) => scrollBy(0, el.getBoundingClientRect().bottom - innerHeight));
    expect(await onTop(), path).toBe(false);

    await page.evaluate(() => scrollTo(0, 0));
    await page.locator('header').getByRole('button', { name: 'Menu' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await onTop(), path).toBe(false);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    const ticks = page.locator('#coffee-table').getByRole('checkbox');
    await ticks.nth(0).click();
    await ticks.nth(1).click();
    const compare = page.getByRole('button', { name: /^(Compare|Porovnať)$/ });
    expect(box.x + box.width, path).toBeLessThan((await compare.locator('..').boundingBox())!.x);
    await compare.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await onTop(), path).toBe(false);
  }
});

test('on a phone the origins map shows every country without scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/origins/');
  const countries = page.locator('main svg a');
  expect(await countries.count()).toBeGreaterThan(10);
  for (const country of await countries.all()) {
    const box = (await country.boundingBox())!;
    expect(box.x + box.width / 2).toBeGreaterThan(0);
    expect(box.x + box.width / 2).toBeLessThan(390);
  }
});

test('this week counts each coffee once, and its headline matches the signpost', async ({ page }) => {
  for (const path of ['/this-week/', '/sk/this-week/']) {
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

test('the Slovak This week headline capitalizes Dearer when prices rise', async ({ page }) => {
  await page.goto('/sk/this-week/');
  const headline = page.locator('main h1');
  await expect(headline).toContainText('Zdražené:');
});

test('the table of new coffees on This week fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/this-week/', '/sk/this-week/']) {
    await page.goto(path);
    const table = page.locator('main [data-slot="table-container"]');
    // A week without new coffees has no table.
    if (!(await table.count())) continue;
    // One row gets a long option, whatever came this week.
    const spill = await table.evaluate((box) => {
      box.querySelector('tbody td:nth-child(3)')!.textContent = '500 g, Zomlieť kávu?: Zrnková káva';
      return box.scrollWidth - box.clientWidth;
    });
    expect(spill, path).toBe(0);
  }
});

test('the header fits phones, tablets, and laptops', async ({ page }) => {
  for (const width of [320, 390, 600, 640, 768, 800, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ['/stats/', '/sk/stats/']) {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      const spill = await page.locator('.site-header > div').evaluate((bar) => bar.lastElementChild!.getBoundingClientRect().right - bar.getBoundingClientRect().right);
      expect(spill, `${width}px ${path}`).toBeLessThanOrEqual(0.5);
    }
  }
});

test('Ko-fi support is visible in the header and mobile menu in both languages', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/');

  for (const [headerLabel, menuLabel] of [
    ['Support', 'Support us on Ko-fi'],
    ['Podpora', 'Podporte nás na Ko-fi'],
  ]) {
    const headerSupport = page.locator('header').getByRole('link', { name: new RegExp(headerLabel) });
    await expect(headerSupport).toBeVisible();
    await expect(page.locator('header').getByText('Ko-fi', { exact: true })).toBeVisible();
    await expect(headerSupport).toHaveAttribute('href', 'https://ko-fi.com/slovakcoffeemap');
    await expect(headerSupport).toHaveAttribute('target', '_blank');

    await page.locator('header').getByRole('button', { name: 'Menu' }).click();
    const menuSupport = page.getByRole('link', { name: new RegExp(menuLabel) });
    await expect(menuSupport).toBeVisible();
    await expect(menuSupport).toHaveAttribute('href', 'https://ko-fi.com/slovakcoffeemap');

    if (headerLabel === 'Support') {
      await page.getByRole('link', { name: 'Slovensky' }).click();
      await expect(page).toHaveURL(/\/sk\/$/);
    }
  }
});

test('the header search finds coffees, countries and guides on any page', async ({ page }) => {
  await page.goto('/sk/brew-methods/v60/');
  const search = page.getByRole('search').getByRole('combobox');
  // The shortcut starts working a moment after hydration.
  await expect(async () => {
    await page.keyboard.press('ControlOrMeta+k');
    await expect(search).toBeFocused({ timeout: 2000 });
  }).toPass();
  // Without diacritics, and only once the coffees have loaded.
  await search.fill('kolumbia');
  const options = page.getByRole('search').getByRole('option');
  await expect.poll(() => options.count()).toBeGreaterThan(1);
  await expect(options.first()).toContainText('Kolumbia');
  // Nothing is marked until an arrow key: down starts at the first, up at the last.
  const marked = page.getByRole('search').locator('[aria-selected="true"]');
  await expect(marked).toHaveCount(0);
  await expect(search).not.toHaveAttribute('aria-activedescendant');
  await search.press('ArrowUp');
  await expect(options.last()).toHaveAttribute('aria-selected', 'true');
  await search.press('ArrowDown');
  await expect(options.first()).toHaveAttribute('aria-selected', 'true');
  await search.press('Escape');
  await expect(options).toHaveCount(0);
  await search.press('ArrowDown');
  await expect(options.first()).toBeVisible();
  await expect(marked).toHaveCount(0);
  await search.press('ArrowDown');
  await search.press('Enter');
  await expect(page).toHaveURL(/\/sk\/origins\/colombia\/$/);
});

test('Enter in the header search shows results and never opens a shop', async ({ page, context }) => {
  const search = page.getByRole('search').getByRole('combobox');
  const type = async (text: string) => {
    await page.goto('/sk/map/');
    await expect(page.locator('astro-island[client="load"]').first()).not.toHaveAttribute('ssr', '');
    const loaded = page.waitForResponse('**/search.json');
    await search.fill(text);
    await (await loaded).finished();
    await expect(page.getByRole('search').getByRole('status')).toHaveText(/^\d+ návrh(y|ov)?$/);
  };
  await type('decaf');
  await expect(page.getByRole('search').getByRole('group', { name: 'Kávy' })).toBeVisible();
  await search.press('Enter');
  await expect(page).toHaveURL(/\/sk\/coffees\/\?q=decaf$/);
  // A mouse that only passes over the list leaves nothing marked.
  await type('decaf');
  const marked = page.getByRole('search').locator('[aria-selected="true"]');
  await page.getByRole('search').getByRole('group', { name: 'Kávy' }).getByRole('option').first().hover();
  await expect(marked).toHaveCount(1);
  await page.mouse.move(2, 700);
  await expect(marked).toHaveCount(0);
  await search.press('Enter');
  await expect(page).toHaveURL(/\/sk\/coffees\/\?q=decaf$/);
  // With no coffee called this, the first of our own pages opens.
  await page.route('**/search.json', (route) => route.fulfill({ json: {} }));
  await type('v60');
  await search.press('Enter');
  await expect(page).toHaveURL(/\/sk\/(filter-recipe|brew-methods\/v60)\/$/);
  // The button does the same.
  await type('v60');
  await page.getByRole('search').getByRole('button').click();
  await expect(page).toHaveURL(/\/sk\/(filter-recipe|brew-methods\/v60)\/$/);
  expect(context.pages()).toHaveLength(1);
});

for (const lang of ['', '/sk']) {
  for (const typed of ['V60', 'moka']) {
    test(`the button and Enter open the same coffees for "${typed}" on ${lang || '/en'}`, async ({ page }) => {
      const search = page.getByRole('search').getByRole('combobox');
      for (const loaded of [true, false]) {
        if (!loaded) await page.route('**/search.json', () => {});
        for (const how of ['button', 'Enter']) {
          await page.goto(`${lang}/map/`);
          await expect(page.locator('astro-island[client="load"]').first()).not.toHaveAttribute('ssr', '');
          await search.fill(typed);
          const coffees = page.getByRole('search').getByRole('group', { name: lang ? 'Kávy' : 'Coffees' });
          if (loaded) await expect(coffees).toBeVisible();
          if (how === 'Enter') await search.press('Enter');
          else await page.getByRole('search').getByRole('button').click();
          await expect(page).toHaveURL(new RegExp(`${lang}/coffees/\\?q=${typed}$`));
          await expect(page.locator('#result-count')).toHaveText(/[1-9]/);
        }
      }
    });
  }
}

test('Enter shows results while the coffees are still loading', async ({ page }) => {
  await page.route('**/search.json', () => {});
  await page.goto('/map/');
  await expect(page.locator('astro-island[client="load"]').first()).not.toHaveAttribute('ssr', '');
  const search = page.getByRole('search').getByRole('combobox');
  await search.fill('v60');
  await expect(page.getByRole('search').getByRole('option').first()).toBeVisible();
  await search.press('Enter');
  await expect(page).toHaveURL(/\/coffees\/\?q=v60$/);
});

test('typing in the search leaves a scrolled page where it is', async ({ page }) => {
  await page.goto('/coffees/');
  await expect(page.locator('#result-count')).not.toHaveText('');
  await page.evaluate(() => scrollTo(0, 1200));
  const search = page.getByRole('search').getByRole('combobox');
  await search.click();
  const before = await page.evaluate(() => scrollY);
  await search.pressSequentially('kenya');
  expect(await page.evaluate(() => scrollY)).toBe(before);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('the search and the other language still work', async ({ page }) => {
    await page.goto('/map/');
    await page.getByRole('search').getByRole('combobox').fill('kenya');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page).toHaveURL(/\/coffees\/\?q=kenya$/);
    await page.locator('footer').getByRole('link', { name: 'Slovensky' }).click();
    await expect(page).toHaveURL(/\/sk\/coffees\/$/);
  });
});

test('the search button opens the coffee table with the typed text', async ({ page }) => {
  await page.goto('/map/');
  await expect(page.locator('astro-island[client="load"]').first()).not.toHaveAttribute('ssr', '');
  await page.getByRole('search').getByRole('combobox').fill('kenya');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL(/\/coffees\/\?q=kenya$/);
  await expect(page.locator('#filter-search')).toHaveValue('kenya');
});

test('the header search still offers pages when the coffees fail to load', async ({ page }) => {
  await page.route('**/search.json', (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('astro-island[client="load"]').first()).not.toHaveAttribute('ssr', '');
  const search = page.getByRole('search');
  await search.getByRole('combobox').fill('map');
  await expect(search.getByRole('status')).toContainText('couldn’t be loaded');
  await search.getByRole('option', { name: 'Roaster map' }).click();
  await expect(page).toHaveURL(/\/map\/$/);
});

test('the theme menu sets, keeps and clears the theme', async ({ page }) => {
  const hydrated = () => expect(page.locator('astro-island[client="load"]').first()).not.toHaveAttribute('ssr', '');
  await page.goto('/map/');
  await hydrated();
  const html = page.locator('html');
  const choose = async (from: string, to: string) => {
    await page.getByRole('button', { name: `Theme: ${from}` }).click();
    await page.getByRole('menuitemradio', { name: to }).click();
  };
  await choose('Auto', 'Dark');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await hydrated();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await choose('Dark', 'Auto');
  await expect(html).not.toHaveAttribute('data-theme');
});

test('the category tabs are on every page and mark the current one', async ({ page }) => {
  const en = ['All', 'Filter', 'Espresso', 'By origin'];
  const sk = ['Všetky', 'Filter', 'Espresso', 'Podľa pôvodu'];
  for (const [path, nav, always, current] of [
    ['/', 'Coffee types', en, null],
    ['/coffees/filter/', 'Coffee types', en, 'Filter'],
    ['/coffees/drip-bags/', 'Coffee types', en, 'Drip bags'],
    ['/sk/origins/kenya/', 'Druhy kávy', sk, 'Podľa pôvodu'],
  ] as const) {
    await page.goto(path);
    const tabs = page.getByRole('navigation', { name: nav });
    for (const name of always) await expect(tabs.getByRole('link', { name, exact: true })).toBeVisible();
    await expect(tabs.locator('[aria-current]')).toHaveText(current ? [current] : []);
  }
  await page.goto('/brew-methods/v60/');
  const guides = page.getByRole('navigation', { name: 'Guides' });
  await expect(guides.getByRole('link')).toHaveText(['Drinks', 'Brew methods', 'Knowledge base'], { useInnerText: true });
  await expect(guides.locator('[aria-current]')).toHaveText(['Brew methods']);
});

test('a category tab leads to at least 10 coffees', async ({ page }) => {
  await page.goto('/');
  const links = page.getByRole('navigation', { name: 'Coffee types' }).getByRole('link');
  const paths = await links.evaluateAll((all) => all.map((a) => a.getAttribute('href')!));
  for (const path of paths.filter((p) => p.startsWith('/coffees/'))) {
    await page.goto(path);
    const count = page.locator('#result-count');
    await expect(count).not.toHaveText('');
    expect(parseInt((await count.innerText()).replace(/\D*(\d+).*/s, '$1')), path).toBeGreaterThanOrEqual(10);
  }
});

test('This week and the map are in the tabs on a phone, in the top bar on a wide screen', async ({ page }) => {
  await page.goto('/map/');
  const tabs = page.locator('.category-tabs').getByRole('navigation', { name: 'Quick links' });
  const bar = page.locator('.top-bar').getByRole('navigation', { name: 'Quick links' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(tabs.getByRole('link')).toHaveText(['This week', 'Map'], { useInnerText: true });
  await expect(tabs.locator('[aria-current="page"]')).toHaveText('Map');
  await expect(bar).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(tabs).toBeHidden();
  await expect(bar.getByRole('link')).toHaveText(['This week', 'Roaster map']);
  // Either side of the width where they change places: never both, never neither.
  for (const width of [800, 815, 816, 830]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(page.getByRole('navigation', { name: 'Quick links' })).toHaveCount(1);
  }
});

test('the top bar says how fresh the prices are, by the visitor\'s clock', async ({ page }) => {
  await page.goto('/map/');
  const bar = page.locator('.top-bar');
  await expect(bar).toContainText(/Prices checked .+ · \d+ coffees from \d+ roasters/);
  await expect(bar.getByRole('link', { name: 'Roaster map' })).toHaveAttribute('aria-current', 'page');
  await page.clock.setFixedTime(Date.now() + 40 * 86_400_000);
  await page.reload();
  await expect(bar).toContainText(/Prices checked \d+ days ago/);
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(bar.getByText(/^Prices checked/)).toBeInViewport({ ratio: 1 });
  await expect(bar.getByRole('link')).toHaveCount(0);
});

test('on a phone only the search row of the header stays in view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/coffees/');
  await page.evaluate(() => scrollTo(0, 1500));
  await expect(page.getByRole('search')).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).not.toBeInViewport();
  expect(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--site-header-h')))).toBeLessThanOrEqual(64);
});

test('the brew timer follows the recipe, pauses and finishes', async ({ page }) => {
  await page.clock.install();
  await page.goto('/brew-methods/v60/');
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

for (const [path, name, trail, hrefs] of [
  ['/origins/colombia/', 'Breadcrumb', ['Home', 'Roasted coffee', 'By origin', 'Colombia'], ['/', '/coffees/', '/origins/']],
  ['/sk/coffees/filter/', 'Omrvinková navigácia', ['Úvod', 'Pražená káva', 'Kávy na filter'], ['/sk/', '/sk/coffees/']],
  ['/brew-methods/v60/', 'Breadcrumb', ['Home', 'Brew methods', 'V60'], ['/', '/brew-methods/']],
  ['/coffees/', 'Breadcrumb', ['Home', 'Roasted coffee'], ['/']],
  ['/stats/', 'Breadcrumb', ['Home', 'What’s in the catalogue'], ['/']],
] as [string, string, string[], string[]][]) {
  test(`the breadcrumb leads back up from ${path}`, async ({ page }) => {
    await page.goto(path);
    const crumbs = page.getByRole('navigation', { name });
    await expect(crumbs.getByRole('listitem')).toHaveText(trail);
    expect(await crumbs.getByRole('link').evaluateAll((as) => as.map((a) => a.getAttribute('href')))).toEqual(hrefs);
    await expect(crumbs.locator('[aria-current="page"]')).toHaveText(trail.at(-1)!);
    // On phones the marked tab stands in for it on the coffee pages.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(crumbs).toBeVisible({ visible: !path.includes('/coffees/') });
  });
}

test('the footer links to every page in the menu', async ({ page }) => {
  await page.goto('/sk/');
  await expect(page.locator('astro-island[client="load"]').first()).not.toHaveAttribute('ssr', '');
  const hrefs = (nav: import('@playwright/test').Locator) =>
    nav.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href')).sort());
  const footer = await hrefs(page.locator('footer nav'));
  await page.locator('header').getByRole('button', { name: 'Menu' }).click();
  expect(footer).toEqual(await hrefs(page.getByRole('navigation', { name: 'Menu' })));
});

test('the filter recipe follows the three choices', async ({ page }) => {
  await page.goto('/filter-recipe/');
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

test('enlarged text keeps the header on phone and tablet screens', async ({ page }) => {
  for (const [path, width] of [['/coffees/', 320], ['/sk/coffees/', 320], ['/coffees/', 375], ['/filter-recipe/', 375], ['/sk/filter-recipe/', 320], ['/sk/filter-recipe/', 1024], ['/sk/brew-methods/aeropress/', 320], ['/sk/brew-methods/french-press/', 320], ['/coffees/', 768]] as const) {
    await page.setViewportSize({ width, height: 760 });
    await page.goto(path);
    for (const size of ['100%', '125%', '200%']) {
      await page.evaluate((fontSize) => {
        document.documentElement.style.fontSize = fontSize;
      }, size);
      await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path} ${width}px ${size}`).toBe(width);
      // The brew timer's clock stays on one line, inside its card.
      for (const clock of await page.getByRole('timer').all()) {
        const { lines, spill } = await clock.evaluate((el) => {
          const digits = document.createRange();
          digits.selectNodeContents(el);
          return { lines: digits.getClientRects().length, spill: digits.getBoundingClientRect().right - el.getBoundingClientRect().right };
        });
        expect(lines, `clock, ${path} ${width}px ${size}`).toBe(1);
        expect(spill, `clock, ${path} ${width}px ${size}`).toBeLessThanOrEqual(1);
      }
    }
  }
});

test('all pages reflow at 320px with 200% text', async ({ page }) => {
  test.slow();
  const routes = [...builtPageRoutes(), '/404.html'];
  expect(routes.length).toBeGreaterThan(60);
  await page.setViewportSize({ width: 320, height: 800 });

  for (const path of routes) {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await page.addStyleTag({ content: 'html { font-size: 200%; }' });
    await page.evaluate(() => document.fonts.ready);
    const overflow = await page.evaluate(() => {
      const clips = (node: Element) => {
        for (let parent: Element | null = node; parent && parent.tagName !== 'BODY'; parent = parent.parentElement) {
          const style = getComputedStyle(parent);
          if (parent.classList.contains('sr-only')) return true;
          if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return true;
          if (['auto', 'scroll', 'hidden', 'clip'].includes(style.overflowX) || style.clipPath !== 'none') return true;
        }
        return false;
      };
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.textContent?.trim() || clips(node.parentElement!)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) {
          if (rect.left < -1 || rect.right > innerWidth + 1) {
            return { text: node.textContent.trim().replace(/\s+/g, ' ').slice(0, 80), left: rect.left, right: rect.right };
          }
        }
      }
      return null;
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBe(320);
    expect(overflow, path).toBeNull();
    // A signpost plate cuts off whatever doesn't fit it. Over the 3D signpost the links are clear panes.
    // 10 px, because the tight lines of the large plates let a letter's empty edges stick out.
    const cut = await page.locator(':is(.signpost, .signpost-left):not([data-drawn] *)').evaluateAll((plates) =>
      plates.filter((p) => p.scrollHeight > p.clientHeight + 10 || p.scrollWidth > p.clientWidth + 1).map((p) => p.textContent!.trim().replace(/\s+/g, ' ')));
    expect(cut, path).toEqual([]);
    // On This week the price goes below a name it would squeeze to a letter a line.
    const names = await page.locator('li > :is(.signpost, .signpost-left):not([data-plate]) > :first-child').evaluateAll((all) => all.map((name) => name.getBoundingClientRect().width));
    expect(Math.min(Infinity, ...names), path).toBeGreaterThanOrEqual(150);
  }
});

for (const width of [390, 1600]) {
  test(`no page asks another site for anything, at ${width} px`, async ({ page, baseURL }) => {
    // Every page, and some draw in 3D, which CI does in software.
    test.setTimeout(180_000);
    const asked = new Set<string>();
    // Nothing is let through, so the test contacts nobody either.
    await page.route((url) => url.origin !== baseURL && url.protocol.startsWith('http'), (route) => {
      const { hostname } = new URL(route.request().url());
      const path = new URL(page.url()).pathname;
      const allowed = hostname === 'gc.zgo.at' || hostname.endsWith('.goatcounter.com') || (path.endsWith('/map/') && hostname === 'tiles.openfreemap.org');
      if (!allowed) asked.add(`${path}: ${hostname}`);
      return route.abort();
    });
    await page.setViewportSize({ width, height: 900 });
    for (const path of builtPageRoutes()) await page.goto(path, { waitUntil: 'load' });
    await page.goto('/', { waitUntil: 'networkidle' });
    expect([...asked]).toEqual([]);
  });
}

test.describe('with touch', () => {
  test.use({ viewport: { width: 375, height: 760 }, hasTouch: true, isMobile: true });

  for (const path of ['/coffees/']) {
    test(`a swipe over the slider scrolls, a drag and a tap move it: ${path}`, async ({ page }) => {
      await page.goto(path);
      const slider = page.getByRole('slider').last();
      await expect(page.locator('#result-count')).not.toHaveText('');
      // The ruler is in the Filters sheet, which scrolls on its own.
      await page.locator('#filters-toggle').click();
      const sheet = page.getByRole('dialog');
      await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      // Room to scroll both ways, wherever the ruler is.
      await sheet.evaluate((el) => (el.style.maxHeight = '400px'));
      await page.locator('[data-slot="slider"]').scrollIntoViewIfNeeded();
      await sheet.evaluate((el) => {
        const footer = el.querySelector<HTMLElement>('[data-slot=sheet-footer]')!;
        // Above the footer, which sticks to the bottom: padding in it would cover the ruler.
        footer.style.marginTop = '400px';
        el.scrollTop += el.querySelector('[data-slot=slider]')!.getBoundingClientRect().top - el.getBoundingClientRect().top - 250;
      });
      const cdp = await page.context().newCDPSession(page);
      const value = () => slider.getAttribute('aria-valuenow');
      const top = () => sheet.evaluate((el) => el.scrollTop);
      const swipe = async (dx: number, dy: number, moves = 10) => {
        const box = (await slider.boundingBox())!;
        const at = (part: number) => [{ x: 280 + dx * part, y: box.y + box.height / 2 + dy * part }];
        // Single touches: Chromium's ready-made scroll gesture scrolls nothing on Linux.
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
        for (let i = 1; i <= moves; i++) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / moves) });
          await page.waitForTimeout(16);
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      };
      const [before, from] = [await value(), await top()];
      // The sheet coasts on after a swipe, taking the slider with it.
      const back = async () => {
        let last = -1;
        await expect.poll(async () => last === (last = await top()), { intervals: [150] }).toBe(true);
        await sheet.evaluate((el, y) => (el.scrollTop = y), from);
        await expect.poll(top).toBe(from);
      };
      await swipe(0, -200);
      await expect.poll(top).toBeGreaterThan(from + 100);
      expect(await value()).toBe(before);
      // A thumb swipes fast and at a slant.
      await back();
      await swipe(80, -200, 4);
      await expect.poll(top).toBeGreaterThan(from + 100);
      expect(await value()).toBe(before);
      await back();
      await swipe(-80, 0);
      await expect.poll(value).not.toBe(before);
      const dragged = await value();
      const box = (await slider.boundingBox())!;
      await page.touchscreen.tap(250, box.y + box.height / 2);
      await expect.poll(value).not.toBe(dragged);
    });
  }

  test('price flags at the same value drag to both ends in the phone Filters sheet', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/sk/coffees/');
    await expect(page.locator('#result-count')).not.toHaveText('');
    await page.locator('#filters-toggle').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    const max = Number(await page.locator('#price-limit').getAttribute('aria-valuemax'));
    const shared = Math.round((max / 2) * 10) / 10;
    await page.goto(`/sk/coffees/?min=${shared}&max=${shared}`);
    await expect(page.locator('#result-count')).not.toHaveText('');
    await page.locator('#filters-toggle').click();
    await expect(page.getByRole('dialog')).toBeVisible();

    const slider = page.locator('[data-slot="slider"]');
    const ruler = page.locator('[data-price-ruler]');
    await slider.scrollIntoViewIfNeeded();
    const floor = page.locator('#price-floor');
    const limit = page.locator('#price-limit');
    const left = page.locator('#price-floor [data-price-flag="left"]');
    const right = page.locator('#price-limit [data-price-flag="right"]');
    const formatted = new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR' }).format(shared);
    await expect(left).toHaveText(formatted);
    await expect(right).toHaveText(formatted);
    const leftBox = (await left.boundingBox())!;
    const rightBox = (await right.boundingBox())!;
    expect(leftBox.x + leftBox.width).toBeLessThanOrEqual(rightBox.x + 1);

    const cdp = await page.context().newCDPSession(page);
    const drag = async (flag: typeof left, ratio: number) => {
      const box = (await ruler.boundingBox())!;
      const grip = (await flag.boundingBox())!;
      const start = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
      const end = { x: box.x + box.width * ratio, y: start.y };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
      for (let step = 1; step <= 10; step++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: start.x + ((end.x - start.x) * step) / 10, y: start.y }],
        });
        await page.waitForTimeout(16);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };

    await drag(left, 0);
    await expect.poll(async () => Number(await floor.getAttribute('aria-valuenow'))).toBeLessThan(shared);
    await drag(right, 1);
    await expect.poll(async () => Number(await limit.getAttribute('aria-valuenow'))).toBeGreaterThan(shared);
    await expect(left).toHaveText('0 €');
    await expect(limit).toHaveAttribute('aria-valuetext', 'Bez limitu');
    await expect(right).toHaveText(`${max}+ €`);
  });
});

test('tabbing back through the table never hides focus behind the sticky bars', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await page.goto('/coffees/?show=all');
  await expect(page.locator('#result-count')).not.toHaveText('');
  await page.locator('#page-size').selectOption('60');
  await page.locator('#coffee-table tbody tr').nth(30).getByRole('checkbox').focus();
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Shift+Tab');
    const gap = await page.evaluate(() => document.activeElement!.getBoundingClientRect().top - document.querySelector('#coffee-table thead')!.getBoundingClientRect().bottom);
    expect(gap, `stop ${i}`).toBeGreaterThanOrEqual(0);
  }
});

test('focus shows in high-contrast mode', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/coffees/');
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).toBe('solid');
  }
});

test.describe('a Slovak browser', () => {
  test.use({ locale: 'sk-SK' });

  test('goes from the homepage to the Slovak one', async ({ page }) => {
    await page.goto('/?a=1#faq');
    await expect(page).toHaveURL(/\/sk\/\?a=1#faq$/);
  });

  test('opens every other page in the language of its address', async ({ page }) => {
    await page.goto('/coffees/');
    await expect(page).toHaveURL(/:\d+\/coffees\/$/);
    await page.goto('/sk/coffees/filter/');
    await expect(page).toHaveURL(/\/sk\/coffees\/filter\/$/);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('scm-lang')))).toEqual([]);
  });

  test('stays in English after picking it', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/sk\/$/);
    await expect(page.locator('astro-island[client="load"]').first()).not.toHaveAttribute('ssr', '');
    await page.getByRole('button', { name: /^Jazyk/ }).click();
    await page.getByRole('menuitemradio', { name: /English/ }).click();
    await expect(page).toHaveURL(/:\d+\/$/);
    await page.goto('/');
    await expect(page).toHaveURL(/:\d+\/$/);
  });
});

test.describe('a Czech browser', () => {
  test.use({ locale: 'cs-CZ' });

  test('goes from the homepage to the Slovak one', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/sk\/$/);
  });
});

test.describe('a British browser', () => {
  test.use({ locale: 'en-GB' });

  test('opens every page in the language of its address', async ({ page }) => {
    for (const path of ['/', '/sk/coffees/', '/coffees/']) {
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(`:\\d+${path}$`));
    }
  });
});
