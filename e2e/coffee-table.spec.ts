import { test, expect, type Page } from '@playwright/test';

// Smoke tests for the coffee table's client-side logic (issue #43):
// filtering, sorting and i18n in CoffeeTableIsland.tsx (the hydrated shadcn
// island behind CoffeeTable.astro). Runs on the fixed coffees in e2e/data and,
// after each scrape, on that day's, so assertions avoid exact counts/values
// and check invariants instead.

const visibleRows = (page: Page) =>
  page.locator('#coffee-table tbody tr:not([hidden])');

// How many coffees match, on this page or not.
const matching = async (page: Page) => parseInt(await page.locator('#result-count').innerText(), 10);

// The table shows 15 coffees a page; this puts them all on one.
async function showAll(page: Page) {
  const size = page.locator('#page-size');
  // The number is read again on each try: filters from the address can still be applying.
  await expect(async () => {
    if (await size.count()) await size.selectOption({ index: 4 }, { timeout: 2_000 });
    await expect(visibleRows(page)).toHaveCount(await matching(page), { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
}

// Phones keep the filters in a sheet; on desktop they are in the toolbar.
async function openFilters(page: Page) {
  await page.locator('#filters-toggle').click();
  await expect(page.locator('#filter-origin')).toBeVisible();
}

async function gotoTable(page: Page, path: string) {
  await page.goto(path);
  // #result-count is filled only once the island has hydrated: clicking or
  // selecting before that would hit server HTML with no handlers yet.
  // Hundreds of rows: a slow CI machine can need more than the usual 5 s.
  await expect(page.locator('#result-count')).not.toHaveText('', { timeout: 15_000 });
}

// Opens one filter's list and ticks the options with these English keys, or
// the first one. Returns the keys.
async function choose(page: Page, filter: string, ...keys: string[]) {
  await page.locator(`#filter-${filter}`).click();
  const options = page.locator('[data-slot="popover-content"][data-state="open"] [role="option"]');
  await expect(options.first()).toBeVisible();
  if (keys.length === 0) keys = [(await options.first().getAttribute('data-value'))!];
  for (const key of keys) await options.and(page.locator(`[data-value="${key}"]`)).click();
  await page.keyboard.press('Escape');
  // Gone, not just closing: reopened mid-animation, the list keeps no focus.
  await expect(page.locator('[data-slot="popover-content"]')).toHaveCount(0);
  return keys;
}

test('table renders rows from products.yaml', async ({ page }) => {
  await gotoTable(page, '/coffees/');
  await expect(page.locator('#coffee-table')).toBeVisible();
  expect(await visibleRows(page).count()).toBeGreaterThan(0);
  // Sorted by price per 100 g, so the first row is the cheapest.
  await expect(visibleRows(page).first()).toContainText('Lowest price');
});

test('the table shows 15 coffees a page, or as many as chosen', async ({ page }) => {
  await gotoTable(page, '/coffees/?show=all');
  const total = await matching(page);
  expect(total).toBeGreaterThan(120);
  const rows = visibleRows(page);
  const range = page.locator('#page-range');
  await expect(rows).toHaveCount(15);
  await expect(range).toHaveText(`1–15 of ${total}`);
  await expect(page.locator('#previous-page')).toBeDisabled();
  // Read by screen readers, for whom the rows on other pages don't exist.
  await expect(page.locator('#coffee-table')).toHaveAttribute('aria-rowcount', String(total + 1));

  // The next page goes on where this one ended, from the top of the table.
  await page.locator('#next-page').click();
  await expect(range).toHaveText(`16–30 of ${total}`);
  await expect(rows.first()).toHaveAttribute('aria-rowindex', '17');
  await expect(rows.first()).toBeInViewport();
  await expect(page.locator('#coffee-table')).toBeFocused();
  const gap = await page.evaluate(
    () => document.querySelector('#coffee-table tbody tr')!.getBoundingClientRect().top - document.querySelector('#coffee-table thead')!.getBoundingClientRect().bottom,
  );
  expect(gap).toBeGreaterThanOrEqual(-1);

  // A bigger page keeps the coffee that was at the top.
  await page.locator('#page-size').selectOption('60');
  await expect(rows).toHaveCount(60);
  await expect(range).toHaveText(`1–60 of ${total}`);
  await page.locator('#next-page').click();
  await expect(range).toHaveText(`61–120 of ${total}`);

  // A smaller page doesn't leave the visitor in the footer.
  await page.locator('#page-size').selectOption('15');
  await expect(range).toHaveText(`61–75 of ${total}`);
  await expect(rows.first()).toBeInViewport();
  await page.locator('#page-size').selectOption('60');

  // Sorting covers every coffee, not only this page, and starts over.
  await page.locator('button[data-sort="per100g"]').first().click();
  await expect(range).toHaveText(`1–60 of ${total}`);
  const dearest = Number(await rows.first().getAttribute('data-per100g'));
  await showAll(page);
  await expect(page.locator('#next-page')).toBeDisabled();
  expect(dearest).toBe(Math.max(...(await shownPrices(page))));
});

const shownRoasters = (page: Page) => visibleRows(page).evaluateAll((trs) => trs.map((tr) => (tr as HTMLElement).dataset.roaster!));

test('the list opens with the cheapest coffee of each roaster', async ({ page, request }) => {
  const drawn = (await (await request.get('/coffees/')).text()).match(/data-roaster="[^"]*"/g)!;
  // One page, or every roaster where the data has fewer.
  const { coffees } = await (await request.get('/coffees.json')).json();
  const count = (rows: { roaster: string }[]) => Math.min(15, new Set(rows.map((c) => c.roaster)).size);
  expect(drawn).toHaveLength(count(coffees));
  expect(new Set(drawn).size).toBe(drawn.length);

  for (const path of ['/coffees/', '/coffees/?size=250', '/sk/coffees/']) {
    await gotoTable(page, path);
    await expect(page.locator('#list-view')).toBeVisible();
    const roasters = await shownRoasters(page);
    expect(roasters, path).toHaveLength(count(path.includes('size') ? coffees.filter((c: { weight_g: number }) => c.weight_g <= 250) : coffees));
    expect(new Set(roasters).size, path).toBe(roasters.length);
    const prices = await shownPrices(page);
    expect(prices, path).toEqual([...prices].sort((a, b) => a - b));
  }
});

test('the line above the table switches between one coffee per roaster and all, and Clear leaves it', async ({ page }) => {
  await gotoTable(page, '/coffees/?origin=Brazil');
  const line = page.locator('#list-view');
  await expect(line).toHaveText('The cheapest coffee of each roaster·Show all');
  const total = await matching(page);
  await line.getByRole('button').click();
  await expect(line).toHaveText('All coffees·Show one per roaster');
  await expect(line.getByRole('button')).toBeFocused();
  await expect(page).toHaveURL(/\?origin=Brazil&show=all$/);
  // The count is of every match, in both views.
  expect(await matching(page)).toBe(total);
  await showAll(page);
  await page.locator('#clear-filters').click();
  await expect(page).toHaveURL(/\/coffees\/\?show=all$/);

  await line.getByRole('button').click();
  await expect(page).toHaveURL(/\/coffees\/$/);
  // A text asks for everything it finds.
  await page.locator('#filter-search').fill('brazil');
  await expect(line).toHaveCount(0);
  await showAll(page);
});

for (const [name, width] of [['desktop', 1280], ['phone', 390]] as const) {
  test(`the number after a roaster shows the rest of its coffees: ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await gotoTable(page, '/coffees/?size=250');
    const row = visibleRows(page).filter({ has: page.locator('[data-more]:visible') }).last();
    const roaster = (await row.getAttribute('data-roaster'))!;
    const more = row.locator('[data-more]:visible');
    const n = parseInt((await more.innerText()).slice(1), 10);
    await expect(more).toHaveAccessibleName(`${n} more coffee${n === 1 ? '' : 's'} from ${roaster}`);
    await more.click();
    await expect.poll(() => matching(page)).toBe(n + 1);
    await showAll(page);
    expect(new Set(await shownRoasters(page))).toEqual(new Set([roaster]));
    await expect(page.locator('[data-more]')).toHaveCount(0);
    await expect(page.locator('#coffee-table')).toBeFocused();
    await expect(visibleRows(page).first()).toBeInViewport();
  });
}

test('a page with 15 coffees or fewer shows them all at once', async ({ page, request }) => {
  const { coffees } = await (await request.get('/coffees.json')).json();
  const urls: Record<string, Set<string>> = {};
  for (const c of coffees) (urls[c.origin] ??= new Set()).add(c.url);
  const origin = Object.keys(urls).find((name) => urls[name].size >= 5 && urls[name].size <= 15 && /^\w+$/.test(name))!;
  await gotoTable(page, `/origins/${origin.toLowerCase()}/`);
  await expect(visibleRows(page)).toHaveCount(urls[origin].size);
  await expect(page.locator('#list-view')).toHaveCount(0);
});

test('origin filter narrows rows to the selected origin only', async ({ page }) => {
  await gotoTable(page, '/coffees/?show=all');
  const total = await matching(page);
  // Option values are the rows' canonical data-origin keys.
  const [firstOrigin] = await choose(page, 'origin');

  const rows = visibleRows(page);
  const filtered = await matching(page);
  await showAll(page);
  expect(filtered).toBeGreaterThan(0);
  expect(filtered).toBeLessThanOrEqual(total);
  for (const origin of await rows.evaluateAll((trs) => trs.map((tr) => (tr as HTMLElement).dataset.origin))) {
    expect(origin).toBe(firstOrigin);
  }
});

test('table defaults to best value per 100 g, and the price header sorts and flips', async ({ page }) => {
  await gotoTable(page, '/coffees/');
  const column = (attr: 'price' | 'per100g') =>
    visibleRows(page).evaluateAll(
      (trs, a) => trs.map((tr) => (tr as HTMLElement).dataset[a as string] || ''),
      attr,
    );
  const ascending = (xs: number[]) => xs.every((x, i) => i === 0 || xs[i - 1] <= x);
  const descending = (xs: number[]) => xs.every((x, i) => i === 0 || xs[i - 1] >= x);

  // Default: €/100 g ascending. Rows without a weight (no per-100 g value)
  // are pinned to the bottom, so only the valued prefix must be ordered.
  const initial = await column('per100g');
  const valued = initial.filter(Boolean).map(Number);
  expect(valued.length).toBeGreaterThan(0);
  expect(initial.slice(0, valued.length).every(Boolean)).toBe(true);
  expect(ascending(valued)).toBe(true);

  // Clicking Price sorts by sticker price ascending…
  const priceHeader = page.locator('button[data-sort="price"]');
  await priceHeader.click();
  expect(ascending((await column('price')).map(Number))).toBe(true);

  // …and clicking it again flips to descending.
  await priceHeader.click();
  expect(descending((await column('price')).map(Number))).toBe(true);
});

test('Slovak locale renders the table and filters still match on English keys', async ({ page }) => {
  await gotoTable(page, '/sk/coffees/?show=all');
  await expect(page.locator('#coffee-table')).toBeVisible();
  expect(await visibleRows(page).count()).toBeGreaterThan(0);

  const [firstOrigin] = await choose(page, 'origin');
  await showAll(page);

  const rows = visibleRows(page);
  expect(await rows.count()).toBeGreaterThan(0);
  // The option VALUE stays the canonical English key from products.yaml
  // even on /sk — switching language must never change which rows match.
  for (const origin of await rows.evaluateAll((trs) => trs.map((tr) => (tr as HTMLElement).dataset.origin))) {
    expect(origin).toBe(firstOrigin);
  }
});

test('each filter button shows its choice, and Clear resets them all', async ({ page }) => {
  await gotoTable(page, '/coffees/');
  const total = await matching(page);
  const roast = page.locator('#filter-roast');
  await choose(page, 'roast', 'filter');
  await choose(page, 'origin', 'Colombia');
  await expect(roast).toHaveText('Filter');
  expect(await matching(page)).toBeLessThan(total);
  await page.locator('#clear-filters').click();
  await expect(roast).toHaveText('Roast');
  await expect.poll(() => matching(page)).toBe(total);
});

test('a filter takes several choices, found without diacritics', async ({ page }) => {
  await gotoTable(page, '/sk/coffees/?show=all');
  await choose(page, 'origin', 'Colombia', 'Ethiopia');
  await expect(page.locator('#filter-origin')).toContainText('+1');
  await showAll(page);
  const origins = await visibleRows(page).evaluateAll((trs) => trs.map((tr) => (tr as HTMLElement).dataset.origin));
  expect([...new Set(origins)].sort()).toEqual(['Colombia', 'Ethiopia']);

  await page.locator('#filter-origin').click();
  await page.keyboard.type('brazilia');
  await expect(page.locator('[data-slot="popover-content"] [role="option"]')).toHaveText(['Brazília']);
});

for (const [name, width] of [['desktop', 1280], ['phone', 390]] as const) {
  test(`ticked coffees compare side by side: ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await gotoTable(page, '/coffees/');
    const ticks = visibleRows(page).getByRole('checkbox');
    const compare = page.getByRole('button', { name: 'Compare', exact: true });
    await ticks.nth(0).click();
    await expect(compare).toBeDisabled();
    await ticks.nth(1).click();
    await ticks.nth(4).click();
    // Three is the most that fits, so the rest can't be ticked.
    await expect(ticks.nth(2)).toBeDisabled();
    await compare.click();

    const sheet = page.getByRole('dialog');
    await expect(sheet.locator('thead a')).toHaveCount(3);
    await expect(sheet.getByText('Lowest', { exact: true })).not.toHaveCount(0);
    for (let left = 3; left > 0; left--) await sheet.getByRole('button', { name: /^Remove/ }).first().click();
    await expect(sheet).toHaveCount(0);
    await expect(ticks.nth(2)).toBeEnabled();
  });
}

// All the buttons, Clear and the count stay on one line.
for (const [width, path] of [
  [1024, '/sk/coffees/'],
  [1280, '/coffees/'],
] as const) {
  test(`the filter row stays on one line at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await gotoTable(page, path);
    await choose(page, 'origin', 'Dominican Republic');
    const middle = async (id: string) => {
      const box = (await page.locator(id).boundingBox())!;
      return box.y + box.height / 2;
    };
    const search = await middle('#filter-search');
    for (const id of ['#filter-roast', '#clear-filters', '#result-count']) {
      expect(Math.abs((await middle(id)) - search), id).toBeLessThan(4);
    }
  });
}

// Slovak names are the longest. Cut, "Pražiareň" and "Praženie" look alike.
for (const width of [1024, 1280]) {
  for (const query of ['origin=Ethiopia', 'size=250&origin=Ethiopia']) {
    test(`no filter name or choice is cut in Slovak at ${width}px: ${query}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await gotoTable(page, `/sk/coffees/?${query}`);
      await expect(page.locator('#filter-origin')).toHaveText('Etiópia');
      await page.evaluate(() => document.fonts.ready);
      const texts = page.locator('[id^="filter-"][role="combobox"] > span');
      await expect(texts).toHaveCount(5);
      expect(await texts.evaluateAll((spans) => spans.filter((s) => s.scrollWidth > s.clientWidth).map((s) => s.textContent))).toEqual([]);
    });
  }
}

test('applied filters show as chips that remove their filter', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoTable(page, '/coffees/');
  const total = await matching(page);
  await openFilters(page);
  await choose(page, 'origin');
  await page.keyboard.press('Escape'); // the sheet

  const chips = page.getByRole('list', { name: 'Active filters' }).getByRole('button');
  await expect(chips).toHaveCount(1);
  expect(await matching(page)).toBeLessThan(total);

  await chips.first().click();
  await expect(chips).toHaveCount(0);
  await expect.poll(() => matching(page)).toBe(total);
});

test('a search with no matches says what was searched and offers a way back', async ({ page }) => {
  await gotoTable(page, '/coffees/');
  await page.locator('#filter-search').fill('zzzz-no-such-coffee');
  const empty = page.locator('#empty-state');
  await expect(empty).toContainText('zzzz-no-such-coffee');
  await empty.getByRole('button').click();
  await expect(page.locator('#filter-search')).toHaveValue('');
  await expect(visibleRows(page).first()).toBeVisible();
});

test('taste searches link to the AI picker in both languages and widths', async ({ page }) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    for (const [path, query, hint, link] of [
      ['/coffees/', 'chocolate', 'Looking for a taste?', '/ai-coffee/'],
      ['/sk/coffees/', 'ovocná', 'Hľadáte podľa chuti?', '/sk/ai-coffee/'],
      ['/sk/coffees/', 'ovocna', 'Hľadáte podľa chuti?', '/sk/ai-coffee/'],
    ] as const) {
      await gotoTable(page, path);
      if (width < 1024) {
        await openFilters(page);
      }
      const field = page.locator('#filter-search');
      const before = (await field.boundingBox())!.y;
      await field.fill(query);
      if (width >= 1024) {
        await expect(page.locator('#taste-search-hint')).toBeVisible();
        expect((await field.boundingBox())!.y, 'the field stays where it is').toBe(before);
      }
      if (width < 1024) {
        await page.keyboard.press('Escape');
      }
      const line = page.locator('#taste-search-hint');
      await expect(line).toBeVisible();
      await expect(line).toContainText(hint);
      await expect(line.getByRole('link')).toHaveAttribute('href', link);
    }

    await gotoTable(page, '/coffees/');
    if (width < 1024) {
      await openFilters(page);
    }
    await page.locator('#filter-search').fill('Kenya');
    if (width < 1024) {
      await page.keyboard.press('Escape');
    }
    await expect(page.locator('#taste-search-hint')).toHaveCount(0);
    if (width < 1024) {
      await openFilters(page);
    }
    await page.locator('#filter-search').fill('');
    if (width < 1024) {
      await page.keyboard.press('Escape');
    }
    await expect(page.locator('#taste-search-hint')).toHaveCount(0);
  }
});

// The names of the events the page sends from now on, kept away from the real account if the build has GoatCounter on.
async function sentEvents(page: Page) {
  const events: string[] = [];
  await page.exposeFunction('counted', (e: { path: string }) => events.push(e.path));
  await page.addInitScript(() => Object.assign(window, { goatcounter: { count: (e: unknown) => (window as any).counted(e) } }));
  await page.route(/gc\.zgo\.at|\.goatcounter\.com/, (route) => route.abort());
  return events;
}

test('each choice in the list is counted once, without what was chosen', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const events = await sentEvents(page);
  await gotoTable(page, '/coffees/');
  const expected = ['list: seen'];
  const sends = async (...names: string[]) => {
    expected.push(...names);
    await expect.poll(() => events).toEqual(expected);
  };
  await sends();

  const view = page.locator('#list-view').getByRole('button');
  for (let i = 0; i < 3; i++) await view.click();
  await sends('list: show all');

  await page.locator('[data-sort="price"]').click();
  await page.locator('[data-sort="price"]').click();
  await sends('list: sort price');
  await page.locator('#page-size').selectOption('30');
  await sends('list: per page 30');
  await page.locator('#page-size').selectOption({ index: 4 });
  await sends('list: per page all');

  await page.getByRole('button', { name: 'Columns' }).click();
  const column = page.getByRole('menuitemcheckbox').first();
  await column.click();
  await column.click();
  await page.keyboard.press('Escape');
  await sends('list: columns');

  const ticks = visibleRows(page).getByRole('checkbox');
  await ticks.nth(0).click();
  await ticks.nth(1).click();
  const compare = page.getByRole('button', { name: 'Compare', exact: true });
  for (let i = 0; i < 2; i++) {
    await compare.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await sends('list: compare');

  await page.locator('#price-limit').press('ArrowLeft');
  await page.locator('#price-limit').press('ArrowLeft');
  await sends('list: price');
  await choose(page, 'size', '250', '500');
  await sends('list: size 250', 'list: size 500');
  for (const filter of ['roaster', 'origin', 'process', 'roast']) {
    await choose(page, filter);
    await sends(`list: ${filter}`);
    await page.locator('#clear-filters').click();
  }
  await page.locator('#filter-search').pressSequentially('ken');
  await sends('list: text');
});

test('a choice from the address is not counted, nor taking it away', async ({ page }) => {
  const events = await sentEvents(page);
  await gotoTable(page, '/coffees/?size=250&q=a&max=50&process=washed&show=all');
  await expect(page.locator('#clear-filters')).toBeVisible();
  await choose(page, 'size', '250');
  await page.locator('#clear-filters').click();
  await expect(page.locator('#filter-search')).toHaveValue('');
  // Long enough for a late event.
  await page.waitForTimeout(500);
  expect(events).toEqual(['list: seen']);
});

test('a pack size pressed on a phone is counted', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const events = await sentEvents(page);
  await gotoTable(page, '/coffees/');
  await page.getByRole('radio', { name: 'up to 250 g' }).click();
  await expect.poll(() => events).toEqual(['list: seen', 'list: size 250']);
});

test('a search with no matches is counted once', async ({ page }) => {
  const events = await sentEvents(page);
  await gotoTable(page, '/coffees/');
  const search = page.locator('#filter-search');
  await search.fill('Zzzz-No-Such-Coffee');
  await expect.poll(() => events).toEqual(['list: seen', 'list: text', 'no-result: zzzz-no-such-coffee']);
  await search.fill('');
  await search.fill('zzzz-no-such-coffee');
  await page.waitForTimeout(2500);
  expect(events).toHaveLength(3);
});

test('decaf page lists decaffeinated coffees of any roast type', async ({ page }) => {
  await gotoTable(page, '/coffees/decaf/');
  const rows = await visibleRows(page).count();
  expect(rows).toBeGreaterThan(0);
  await expect(page.locator('#coffee-table .ct-decaf-tag')).toHaveCount(rows);
});

// Slovak labels are longer, so a column that fits in English can clip there.
for (const width of [1024, 1280]) {
  test(`no table cell spills out of its column in Slovak at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const view of ['', '?show=all']) {
      await gotoTable(page, `/sk/coffees/${view}`);
      // Fewer than 16 roasters fit on one page.
      if (await page.locator('#page-size').count()) {
        await page.locator('#page-size').selectOption({ index: 4 });
        await expect(page.locator('#next-page')).toBeDisabled();
      }
      const spilling = await page
        .locator('#coffee-table th, #coffee-table td')
        .evaluateAll((cells) => cells.filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => c.textContent));
      expect(spilling, view).toEqual([]);
    }
  });
}

// PRODUCT.md: nothing buries the table for someone who came to buy.
for (const [name, width, height, path, limit] of [
  ['desktop', 1440, 900, '/sk/coffees/', 490],
  ['desktop', 1440, 900, '/sk/origins/colombia/', 490],
  // Low enough for three coffees.
  ['phone', 390, 844, '/sk/coffees/', 460],
  ['phone', 390, 844, '/coffees/filter/', 460],
  // Its breadcrumb and the country's shape take more room.
  ['phone', 390, 844, '/sk/origins/colombia/', 505],
] as const) {
  test(`the first coffee is on the first screen: ${name} ${path}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await gotoTable(page, path);
    const box = await visibleRows(page).first().boundingBox();
    expect(box!.y).toBeLessThan(limit);
  });
}

test('a row names its country once: under the name on phones, in the column from 520px', async ({ page }) => {
  await gotoTable(page, '/coffees/?show=all');
  await showAll(page);
  for (const [width, inLine] of [[390, true], [519, true], [520, false], [600, false]] as const) {
    await page.setViewportSize({ width, height: 844 });
    const wrong = await visibleRows(page).evaluateAll(
      (trs, inLine) =>
        trs.filter((tr) => {
          const [name, , origin] = (tr as HTMLTableRowElement).cells;
          const country = (tr as HTMLElement).dataset.origin!;
          const line = [...name.querySelectorAll('span')].filter((s) => s.textContent === ` · ${country}` && s.getClientRects().length);
          return line.length !== (inLine ? 1 : 0) || (origin.getClientRects().length > 0) === inLine;
        }).map((tr) => (tr as HTMLElement).dataset.name),
      inLine,
    );
    expect(wrong, `${width}px`).toEqual([]);
  }
});

test('phones choose the pack size above the table, in step with the Filters sheet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoTable(page, '/coffees/');
  const total = await matching(page);
  const sizes = page.getByRole('radiogroup', { name: 'Pack' });
  const marked = sizes.getByRole('radio', { checked: true });
  await expect(marked).toHaveAccessibleName('Any size');
  await sizes.getByRole('radio', { name: 'up to 250 g' }).click();
  await expect(page).toHaveURL(/\?size=250$/);
  expect(await matching(page)).toBeLessThan(total);
  // The marked button says it, so there is no chip.
  const chips = page.getByRole('list', { name: 'Active filters' }).getByRole('button');
  await expect(chips).toHaveCount(0);

  // Two sizes: no single button can show them.
  await openFilters(page);
  await expect(page.locator('#filter-size')).toHaveText('up to 250 g');
  await choose(page, 'size', '500');
  await page.keyboard.press('Escape');
  await expect(sizes.getByRole('radio')).toHaveCount(4);
  await expect(marked).toHaveCount(0);
  await expect(chips).toHaveText(['Pack: up to 250 g, 251–500 g']);
  await sizes.getByRole('radio', { name: 'Any size' }).click();
  await expect.poll(() => matching(page)).toBe(total);

  await gotoTable(page, '/coffees/?size=over-1000');
  await expect(marked).toHaveCount(0);
  await expect(chips).toHaveText(['Pack: over 1 kg']);
});

for (const [width, height] of [[375, 667], [390, 844]]) {
  test(`the button that closes the Filters sheet is always in view at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await gotoTable(page, '/coffees/');
    await openFilters(page);
    const sheet = page.getByRole('dialog');
    const show = sheet.getByRole('button', { name: /^Show \d+ coffees$/ });
    await expect(show).toBeInViewport({ ratio: 1 });

    // At the end of the sheet it covers nothing of the last field.
    await sheet.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect(show).toBeInViewport({ ratio: 1 });
    const footer = (await sheet.locator('[data-slot="sheet-footer"]').boundingBox())!;
    const fields = (await sheet.locator('[data-slot="sheet-header"] + div').boundingBox())!;
    expect(fields.y + fields.height).toBeLessThanOrEqual(footer.y);
  });
}

test('phones keep the text field and the price ruler in the Filters sheet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoTable(page, '/coffees/?q=kenya');
  // The text from the address applies a moment after the table is ready.
  const all = parseInt(await page.locator('main strong').first().innerText(), 10);
  await expect.poll(() => matching(page)).toBeLessThan(all);
  const found = await matching(page);
  const chips = page.getByRole('list', { name: 'Active filters' }).getByRole('button');
  await expect(chips).toHaveText(['“kenya”']);
  // The header's search is the only text field in view.
  const fields = page.locator('input:visible');
  await expect(fields).toHaveCount(1);
  await expect(page.getByRole('slider')).toHaveCount(0);

  await openFilters(page);
  // Without the keyboard covering the sheet.
  await expect(page.getByRole('dialog')).toBeFocused();
  await expect(page.getByLabel('Find in this list')).toHaveValue('kenya');
  await page.locator('#price-limit').press('PageDown');
  await page.getByRole('button', { name: /^Show \d+ coffees$/ }).click();
  await expect(chips).toHaveCount(2);
  await chips.filter({ hasText: 'kenya' }).click();
  await expect.poll(() => matching(page)).toBeGreaterThan(found);
  await page.locator('#clear-filters').click();
  await expect(chips).toHaveCount(0);
  await expect(page.locator('#filters-toggle')).toBeFocused();
});

test('ruler, result count and phone sheet count the same coffees in both languages', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of [
    '/coffees/?origin=Ethiopia&process=natural&min=5&max=8&show=all',
    '/sk/coffees/?origin=Ethiopia&process=natural&min=5&max=8&show=all',
    '/coffees/?min=5&max=8&show=all',
    '/sk/coffees/?min=5&max=8&show=all',
    '/coffees/?q=ethiopia&show=all',
    '/sk/coffees/?q=ethiopia&show=all',
  ]) {
    await gotoTable(page, path);
    await openFilters(page);
    const count = await matching(page);
    await expect(page.getByRole('button', { name: new RegExp(`\\b${count}\\b`) })).toBeVisible();
    await expect(page.locator('#result-count')).toContainText(String(count));

    if (path.includes('min=')) {
      const line = await page.locator('[data-price-ruler]').evaluate((ruler) => ruler.previousElementSibling?.textContent ?? '');
      const match = line.match(/:\s*(\d+)\s+(?:of|z)\s+\d+/);
      expect(match, path).not.toBeNull();
      expect(Number(match![1]), path).toBe(count);
    }
    await page.keyboard.press('Escape');
  }
});

test('a tablet turned round with the Filters sheet open gets one working desktop toolbar', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await gotoTable(page, '/coffees/?origin=Colombia');
  await openFilters(page);
  await page.setViewportSize({ width: 1180, height: 820 });
  // At once, without waiting for a closing animation.
  const search = page.locator('#filter-search');
  expect(await page.waitForFunction(() => document.querySelector('[role=group] #filter-origin') && document.querySelectorAll('#filter-search').length).then((n) => n.jsonValue())).toBe(1);
  await page.locator('#clear-filters').click();
  await expect(search).toBeFocused();
  await expect(search).toHaveCount(1);
});

test('homepage and table agree on how many coffees there are', async ({ page }) => {
  await page.goto('/');
  const count = (await page.locator('[data-carousel] [role="group"]').first().innerText()).match(/(\d+)\s+coffees/)![1];
  await gotoTable(page, '/coffees/');
  await expect(page.locator('main')).toContainText(`${count} coffees`);
  // The ruler leaves out capsules and drip bags, but never counts one twice.
  await page.locator('#price-limit').press('PageDown');
  const onRuler = (await page.locator('main').innerText()).match(/ of (\d+) coffees/)![1];
  expect(Number(onRuler)).toBeLessThanOrEqual(Number(count));
});

const shownPrices = (page: Page) =>
  visibleRows(page).evaluateAll((trs) => trs.map((tr) => Number((tr as HTMLElement).dataset.per100g)));

test('dragging the price ruler limits the table, and its chip lifts the limit', async ({ page }) => {
  await gotoTable(page, '/coffees/?show=all');
  const total = await matching(page);
  const handle = page.locator('#price-limit');
  await expect(handle).toHaveAttribute('aria-valuetext', 'No limit');

  const box = (await handle.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x - 300, y, { steps: 5 });
  await page.mouse.up();

  const limit = Number(await handle.getAttribute('aria-valuenow'));
  await expect.poll(async () => Math.max(...(await shownPrices(page)))).toBeLessThanOrEqual(limit);
  await showAll(page);
  const prices = await shownPrices(page);
  expect(prices.length).toBeGreaterThan(0);
  expect(prices.length).toBeLessThan(total);
  // Rows with an unclear price can't be shown to be within the limit.
  expect(prices.every((p) => p > 0)).toBe(true);

  await page.getByRole('list', { name: 'Active filters' }).getByRole('button').click();
  await expect.poll(() => matching(page)).toBe(total);
  await expect(handle).toHaveAttribute('aria-valuetext', 'No limit');
});

test('the two price handles leave the coffees between them, also from a link', async ({ page }) => {
  await gotoTable(page, '/coffees/?min=5&max=8&show=all');
  await expect.poll(async () => Math.min(...(await shownPrices(page)))).toBeGreaterThanOrEqual(5);
  await showAll(page);
  const prices = await shownPrices(page);
  expect(prices.length).toBeGreaterThan(0);
  expect(Math.min(...prices)).toBeGreaterThanOrEqual(5);
  expect(Math.max(...prices)).toBeLessThanOrEqual(8);
  await page.locator('#price-floor').press('ArrowRight');
  await expect(page).toHaveURL(/min=5\.1&max=8&show=all/);
  await page.getByRole('list', { name: 'Active filters' }).getByRole('button', { name: /€5\.10 to €8\.00/ }).click();
  await expect(page).toHaveURL(/\/coffees\/\?show=all$/);
});

test('price flags replace the scale ends and match both selected prices', async ({ page }) => {
  for (const [path, locale, start, end] of [
    ['/coffees/', 'en-IE', '€0', (max: number) => `€${max}+`],
    ['/sk/coffees/', 'sk-SK', '0 €', (max: number) => `${max}+ €`],
  ] as const) {
    await gotoTable(page, path);
    const max = Number(await page.locator('#price-limit').getAttribute('aria-valuemax'));
    const left = page.locator('#price-floor [data-price-flag="left"]');
    const right = page.locator('#price-limit [data-price-flag="right"]');
    await expect(left).toHaveText(start);
    await expect(right).toHaveText(end(max));

    const ruler = (await page.locator('[data-price-ruler]').boundingBox())!;
    for (const flag of [left, right]) {
      const box = (await flag.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(ruler.x - 1);
      expect(box.x + box.width).toBeLessThanOrEqual(ruler.x + ruler.width + 1);
    }

    const shared = Math.round((max / 2) * 10) / 10;
    await gotoTable(page, `${path}?min=${shared}&max=${shared}`);
    const formatted = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(shared);
    const sharedLeft = page.locator('#price-floor [data-price-flag="left"]');
    const sharedRight = page.locator('#price-limit [data-price-flag="right"]');
    await expect(sharedLeft).toHaveText(formatted);
    await expect(sharedRight).toHaveText(formatted);
    const leftBox = (await sharedLeft.boundingBox())!;
    const rightBox = (await sharedRight.boundingBox())!;
    expect(leftBox.x + leftBox.width).toBeLessThanOrEqual(rightBox.x + 1);
    await expect(page.locator('[data-slot="slider"]').locator('xpath=../..').locator('p').first()).toContainText(formatted);
  }
});

test('a price flag never covers half of a number on the scale', async ({ page }) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const query of ['', '?min=5&max=8', '?min=4.6&max=9.7']) {
      await gotoTable(page, `/sk/coffees/${query}`);
      if (width < 1024) await page.locator('#filters-toggle').click();
      const flags = await page.locator('[data-price-flag]').all();
      const numbers = await page.locator('[data-price-ruler] + div > span').all();
      for (const flag of flags) {
        const a = (await flag.boundingBox())!;
        for (const number of numbers) {
          const b = (await number.boundingBox())!;
          expect(b.x + b.width <= a.x || b.x >= a.x + a.width, `${width}px ${query} ${await number.textContent()}`).toBe(true);
        }
      }
    }
  }
});

test('mouse dragging and arrow keys move both price flags to the scale ends', async ({ page }) => {
  await gotoTable(page, '/coffees/');
  const floor = page.locator('#price-floor');
  const limit = page.locator('#price-limit');
  const ruler = page.locator('[data-price-ruler]');
  const max = Number(await limit.getAttribute('aria-valuemax'));
  const shared = Math.round((max / 2) * 10) / 10;
  await gotoTable(page, `/coffees/?min=${shared}&max=${shared}`);

  const drag = async (flag: string, ratio: number) => {
    const box = (await ruler.boundingBox())!;
    const grip = (await page.locator(flag).boundingBox())!;
    const y = grip.y + grip.height / 2;
    await page.mouse.move(grip.x + grip.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * ratio, y, { steps: 8 });
    await page.mouse.up();
  };

  await drag('#price-floor [data-price-flag="left"]', 0.01);
  await expect.poll(async () => Number(await floor.getAttribute('aria-valuenow'))).toBeLessThan(shared);
  await drag('#price-limit [data-price-flag="right"]', 0.99);
  await expect.poll(async () => Number(await limit.getAttribute('aria-valuenow'))).toBeGreaterThan(shared);

  await floor.press('Home');
  await expect(floor).toHaveAttribute('aria-valuenow', '0');
  await expect(page.locator('#price-floor [data-price-flag="left"]')).toHaveText('€0');
  await limit.press('End');
  await expect(limit).toHaveAttribute('aria-valuetext', 'No limit');
  await expect(page.locator('#price-limit [data-price-flag="right"]')).toHaveText(`€${max}+`);
});

test('columns can be hidden, and a row\'s menu filters by its roaster', async ({ page }) => {
  await gotoTable(page, '/coffees/');
  const headers = page.locator('#coffee-table').getByRole('columnheader');
  await expect(headers).toHaveCount(8);
  await page.getByRole('button', { name: 'Columns' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Weight' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Process' }).click();
  await page.keyboard.press('Escape');
  await expect(headers).toHaveCount(6);

  const row = visibleRows(page).nth(1);
  const roaster = (await row.getAttribute('data-roaster'))!;
  await row.getByRole('button', { name: /^Actions for/ }).click();
  await expect(page.getByRole('menuitem', { name: /Report wrong data/ })).toHaveAttribute('href', /wrong-data\.yml/);
  await page.getByRole('menuitem', { name: `Only ${roaster}`, exact: true }).click();
  await expect.poll(() => visibleRows(page).evaluateAll((rows) => [...new Set(rows.map((r) => r.getAttribute('data-roaster')))])).toEqual([roaster]);
});

test('the handle lifts a limit from a link that is beyond the end of the ruler', async ({ page }) => {
  await gotoTable(page, '/coffees/?max=500');
  const handle = page.locator('#price-limit');
  await expect(handle).toHaveAttribute('aria-valuetext', /500/);
  await handle.press('End');
  await expect(handle).toHaveAttribute('aria-valuetext', 'No limit');
});

test('the price limit works from the keyboard and with Clear', async ({ page }) => {
  await gotoTable(page, '/sk/coffees/');
  const total = await matching(page);
  const handle = page.locator('#price-limit');
  // Down to €0, below any coffee, €1 a press.
  for (let left = 60; left && Number(await handle.getAttribute('aria-valuenow')) > 0; left--) await handle.press('PageDown');
  await expect(page.locator('#empty-state')).toBeVisible();
  await page.locator('#clear-filters').click();
  await expect.poll(() => matching(page)).toBe(total);
});

test('sorting glides the rows, but not under reduced motion', async ({ page, request }) => {
  const runningAfterSort = () =>
    page.evaluate(() => {
      document.querySelector<HTMLElement>('button[data-sort="name"]')!.click();
      return new Promise<number>((resolve) =>
        requestAnimationFrame(() =>
          resolve(
            document
              .querySelector('#coffee-table tbody')!
              .getAnimations({ subtree: true })
              .filter((a) => !(a instanceof CSSTransition)).length,
          ),
        ),
      );
    });
  // All on one page before and after the sort: several rows glide.
  const { coffees } = await (await request.get('/coffees.json')).json();
  const urls: Record<string, Set<string>> = {};
  for (const c of coffees) (urls[c.roaster] ??= new Set()).add(c.url);
  const roaster = Object.keys(urls).find((name) => urls[name].size >= 8 && urls[name].size <= 15)!;
  await gotoTable(page, `/coffees/?${new URLSearchParams({ roaster })}`);
  await expect(page.locator('#page-size')).toHaveCount(0);
  expect(await runningAfterSort()).toBeGreaterThan(1);

  // Another page of coffees after the sort: a cross-fade.
  await gotoTable(page, '/coffees/');
  expect(await runningAfterSort()).toBeGreaterThan(0);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await gotoTable(page, '/coffees/decaf/');
  expect(await runningAfterSort()).toBe(0);
});

test('each coffee is one row, at its cheapest pack, with the rest under "N packs"', async ({ page }) => {
  await gotoTable(page, '/coffees/?show=all');
  await showAll(page);
  const urls = await visibleRows(page)
    .locator('td:first-child a[target="_blank"]:not([aria-label])')
    .evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).href));
  expect(urls.length).toBe(await visibleRows(page).count());
  expect(new Set(urls).size).toBe(urls.length);

  const row = visibleRows(page).filter({ hasText: /from\s*€/ }).first();
  const shown = Number(await row.getAttribute('data-per100g'));
  const button = row.getByRole('button', { name: /^\d+ packs/ });
  const count = parseInt((await button.textContent())!, 10);
  await button.click();
  const options = page.getByRole('dialog').locator('tbody tr');
  await expect(options).toHaveCount(count);
  const prices = (await options.locator('td:last-child').allTextContents())
    .filter((text) => text.startsWith('€'))
    .map((text) => Number(text.slice(1)));
  expect(Math.min(...prices)).toBeCloseTo(shown, 1);
});

test('options follow the roast filter', async ({ page }) => {
  await gotoTable(page, '/coffees/?show=all');
  await choose(page, 'roast', 'espresso');
  await showAll(page);
  const roasts = await visibleRows(page).evaluateAll((trs) => trs.map((tr) => (tr as HTMLElement).dataset.roast));
  expect(roasts.length).toBeGreaterThan(0);
  expect(roasts.every((r) => r === 'espresso')).toBe(true);
  await expect(visibleRows(page).filter({ hasText: 'Filter / Espresso' })).toHaveCount(0);
});

for (const [root, label] of [['', 'Roast not stated'], ['/sk', 'Praženie neuvedené']] as const) {
  test(`coffees without a stated roast can be picked out, and promise none: ${root}`, async ({ page, request }) => {
    const { coffees } = await (await request.get('/coffees.json')).json();
    const unstated = new Set<string>(coffees.filter((c: { roast_type: string | null }) => c.roast_type === null).map((c: { url: string }) => c.url));
    test.skip(unstated.size === 0, 'every coffee in this data has a roast type');

    await gotoTable(page, `${root}/coffees/?show=all`);
    await choose(page, 'roast', 'not-stated');
    await expect(page.locator('#filter-roast')).toHaveText(label);
    expect(await matching(page)).toBe(unstated.size);
    await showAll(page);
    await expect(visibleRows(page).filter({ hasText: label })).toHaveCount(unstated.size);

    for (const kind of ['filter', 'espresso', 'nespresso', 'drip-bags']) {
      await gotoTable(page, `${root}/coffees/${kind}/?show=all`);
      await showAll(page);
      expect(await page.locator('#coffee-table [data-roast="not-stated"]').count(), kind).toBe(0);
    }
    // The recipe finder suggests filter coffees; all of them are in the page's data.
    const finder = await (await request.get(`${root}/filter-recipe/`)).text();
    expect([...unstated].filter((url) => finder.includes(url))).toEqual([]);
  });
}

const shownWeights = (page: Page) =>
  visibleRows(page).evaluateAll((trs) => trs.map((tr) => Number((tr as HTMLElement).dataset.weight)));

test('a pack size leaves only packs of that size, in the table, the ruler and the address', async ({ page }) => {
  // A page without capsules, which the ruler of /coffees/ leaves out.
  await gotoTable(page, '/coffees/filter/?show=all');
  const total = await matching(page);
  const heading = page.locator('main p', { hasText: 'Taller bars' });
  const anySize = await heading.innerText();
  await showAll(page);
  expect(Math.max(...(await shownWeights(page)))).toBeGreaterThan(250);
  await choose(page, 'size', '250');
  await expect(page.locator('#filter-size')).toHaveText('up to 250 g');
  await expect(page).toHaveURL(/\/coffees\/filter\/\?size=250&show=all$/);
  expect(await matching(page)).toBeLessThan(total);
  await showAll(page);
  const weights = await shownWeights(page);
  expect(Math.min(...weights)).toBeGreaterThan(0);
  expect(Math.max(...weights)).toBeLessThanOrEqual(250);
  const prices = (await shownPrices(page)).filter(Boolean);
  expect(prices).toEqual([...prices].sort((a, b) => a - b));
  // By its count: the cheapest and the dearest coffee can both be in small packs.
  await page.locator('#price-limit').press('PageDown');
  await expect(page.locator('main')).toContainText(` of ${prices.length} coffees`);

  await page.locator('#clear-filters').click();
  await expect(heading).toHaveText(anySize);
  await expect.poll(() => matching(page)).toBe(total);
});

test('a link can choose a pack size, together with other filters', async ({ page }) => {
  await gotoTable(page, '/sk/coffees/?size=250&show=all');
  await expect(page.locator('#filter-size')).toHaveText('do 250 g');
  const small = await matching(page);
  expect(Math.max(...(await shownWeights(page)))).toBeLessThanOrEqual(250);

  await gotoTable(page, '/coffees/?size=250&size=500&origin=Colombia&max=9&show=all');
  await expect(page.locator('#filter-size')).toHaveText('up to 250 g +1');
  expect(await matching(page)).toBeLessThan(small);
  await showAll(page);
  const rows = await visibleRows(page).evaluateAll((trs) => trs.map((tr) => ({ ...(tr as HTMLElement).dataset })));
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.filter((r) => r.origin !== 'Colombia' || Number(r.weight) > 500 || !(Number(r.per100g) <= 9))).toEqual([]);
});

test('the category tabs keep the pack size and the view, and only those', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoTable(page, '/sk/coffees/?q=a&show=all');
  const tab = (name: string) => page.locator('[data-tabs]').getByRole('link', { name, exact: true });
  const size = (name: string) => page.getByRole('radio', { name, exact: true });

  // Chosen on the page, without a reload, and opened in a new tab.
  await size('do 250 g').click();
  await expect(page).toHaveURL(/size=250/);
  const opened = context.waitForEvent('page');
  await tab('Espresso').click({ button: 'middle' });
  const other = await opened;
  await expect(other).toHaveURL(/\/sk\/coffees\/espresso\/\?size=250&show=all$/);
  await other.close();

  // Without a size again, the same link has only the view.
  await size('Všetky').click();
  await expect(page).not.toHaveURL(/size=/);
  await tab('Espresso').dispatchEvent('pointerdown');
  await expect(tab('Espresso')).toHaveAttribute('href', /\/espresso\/\?show=all$/);

  await size('do 250 g').click();
  await expect(page).toHaveURL(/size=250/);
  for (const name of ['Podľa pôvodu', 'Nápoje', 'Spôsoby prípravy', 'Všetko o káve']) {
    await tab(name).dispatchEvent('pointerdown');
    await expect(tab(name)).not.toHaveAttribute('href', /\?/);
  }
  await tab('Espresso').click();
  await expect(page).toHaveURL(/\/sk\/coffees\/espresso\/\?size=250&show=all$/);
  await expect(size('do 250 g')).toBeChecked();
  await showAll(page);
  expect(Math.max(...(await shownWeights(page)))).toBeLessThanOrEqual(250);
});

test('a ticked coffee keeps its pack of the chosen size when a search hides its row', async ({ page }) => {
  await gotoTable(page, '/coffees/?show=all');
  // A coffee whose cheapest pack is bigger than 250 g, but that has a small one too.
  await choose(page, 'size', '250');
  await showAll(page);
  const small = await visibleRows(page).evaluateAll((trs) => trs.map((tr) => tr.querySelector('a')!.href));
  await page.locator('#clear-filters').click();
  await showAll(page);
  const i = await visibleRows(page).evaluateAll(
    (trs, urls) => trs.findIndex((tr) => Number((tr as HTMLElement).dataset.weight) >= 1000 && urls.includes(tr.querySelector('a')!.href)),
    small,
  );
  await visibleRows(page).nth(i).getByRole('checkbox').click();
  await choose(page, 'size', '250');
  await page.locator('#filter-search').fill('zzzz-no-such-coffee');
  await expect(page.locator('#empty-state')).toBeVisible();
  await page.locator('#filter-search').fill('kenya');
  await visibleRows(page).getByRole('checkbox', { checked: false }).first().click();
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  const weights = (await page.getByRole('dialog').innerText()).match(/· (\d+) g/g)!.map((w) => parseInt(w.slice(2), 10));
  expect(weights).toHaveLength(2);
  expect(Math.max(...weights)).toBeLessThanOrEqual(250);
});

test('a coffee sold in both roasts stays ticked for comparison when a filter changes its pack', async ({ page }) => {
  await gotoTable(page, '/coffees/?show=all');
  await showAll(page);
  const both = visibleRows(page).filter({ hasText: /Filter \/ Espresso|Espresso \/ Filter/ }).first();
  const name = (await both.getAttribute('data-name'))!;
  await both.getByRole('checkbox').click();
  for (const roast of ['filter', 'espresso']) {
    await choose(page, 'roast', roast);
    await showAll(page);
    await expect(page.locator(`#coffee-table tr[data-name="${name}"]`).getByRole('checkbox', { checked: true })).toHaveCount(1);
    await page.locator('#clear-filters').click();
  }
});

test('the packs button sits under the name, also where no roast line separates them', async ({ page }) => {
  await gotoTable(page, '/coffees/espresso/?show=all');
  await showAll(page);
  const beside = await visibleRows(page).evaluateAll((trs) =>
    trs.filter((tr) => {
      const button = tr.querySelector('button[aria-haspopup="dialog"][aria-label]');
      const link = tr.querySelector('a[target="_blank"]:not([aria-label])')!;
      return button && button.getBoundingClientRect().top < link.getBoundingClientRect().bottom;
    }).length,
  );
  expect(await visibleRows(page).getByRole('button', { name: /^\d+ packs/ }).count()).toBeGreaterThan(0);
  expect(beside).toBe(0);
});

test('a link can filter the table, and the filters go into the address', async ({ page }) => {
  await page.goto('/map/#bratislava');
  await page.locator('main li[id]').getByRole('link', { name: 'Goriffee', exact: true }).click();
  await expect(page).toHaveURL(/\/coffees\/\?roaster=Goriffee$/);
  await expect(page.locator('#result-count')).not.toHaveText('');
  await showAll(page);
  const roasters = await page.locator('#coffee-table tbody tr').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-roaster')));
  expect(new Set(roasters)).toEqual(new Set(['Goriffee']));
  // The other language keeps the filter.
  await page.getByRole('button', { name: /^Language/ }).click();
  await page.getByRole('menuitemradio', { name: /Slovensky/ }).click();
  await expect(page).toHaveURL(/\/sk\/coffees\/\?roaster=Goriffee$/);
  await expect(page.locator('#result-count')).not.toHaveText('');
  await page.getByRole('button', { name: 'Vymazať' }).first().click();
  await expect(page).toHaveURL(/\/sk\/coffees\/$/);
});

test.describe('a link with filters on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  const address = '/coffees/?size=250&q=kenya';

  test('does not move the rows while it loads', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { shift: number };
      w.shift = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & { value: number })[]) w.shift += entry.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    // The table's script waits until the page is drawn, as on a slow phone.
    let load = () => {};
    const drawn = new Promise<void>((resolve) => (load = resolve));
    await page.route('**/_astro/CoffeeTableIsland*.js', async (route) => {
      await drawn;
      await route.continue();
    });
    await page.goto(address, { waitUntil: 'commit' });
    await expect(page.locator('footer')).toBeAttached();
    await expect(page.locator('#table-wrap')).toBeHidden();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const loading = page.locator('#table-loading');
    await expect(loading).toHaveText('Loading coffees…');
    await expect(loading.getByRole('status')).toBeVisible();
    await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0);
    load();

    await expect(page.locator('#table-wrap')).toBeVisible();
    await expect(loading).toBeHidden();
    for (const text of await visibleRows(page).allInnerTexts()) expect(text).toMatch(/kenya/i);
    // Longer than a chip takes to open.
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { shift: number }).shift)).toBeLessThan(0.1);
  });

  test('shows the table after a while if its script fails to load', async ({ page }) => {
    await page.clock.install();
    // Astro tries again, at an address with ?astro-retry.
    await page.route('**/_astro/CoffeeTableIsland*', (route) => route.abort());
    await page.goto(address);
    await expect(page.locator('#table-wrap')).toBeHidden();
    await page.clock.fastForward(10_000);
    await expect(page.locator('#table-wrap')).toBeVisible();
  });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('shows the table', async ({ page }) => {
      await page.goto(address);
      await expect(visibleRows(page).first()).toBeVisible();
    });
  });
});

test('a link can filter by a roaster whose coffees are not in the server HTML', async ({ page, request }) => {
  const { coffees } = await (await request.get('/coffees.json')).json();
  const drawn = await (await request.get('/coffees/')).text();
  const late = coffees.map((c: { roaster: string }) => c.roaster).find((name: string) => !drawn.includes(`data-roaster="${name}"`) && /^[\w ]+$/.test(name));
  expect(late).toBeTruthy();

  const address = `/coffees/?${new URLSearchParams({ roaster: late })}`;
  await gotoTable(page, address);
  await showAll(page);
  const roasters = await visibleRows(page).evaluateAll((rows) => rows.map((r) => r.getAttribute('data-roaster')));
  expect(new Set(roasters)).toEqual(new Set([late]));
  // The address follows the filters after 300 ms: it must still name the roaster.
  await page.waitForTimeout(500);
  expect(new URL(page.url()).searchParams.get('roaster')).toBe(late);
});

test('a shop sees that the visitor came from us', async ({ page, context, baseURL }) => {
  const ours = new URL(baseURL!);
  // Never reach a real shop.
  await context.route((url) => url.host !== ours.host, (route) => route.fulfill({ contentType: 'text/html', body: 'A shop' }));
  await gotoTable(page, '/coffees/');
  const link = visibleRows(page).first().locator('a[target="_blank"]');
  const shop = await link.evaluate((a: HTMLAnchorElement) => a.href);
  const [tab, request] = await Promise.all([
    context.waitForEvent('page'),
    context.waitForEvent('request', (r) => r.url() === shop),
    link.click(),
  ]);
  expect(tab).not.toBe(page);
  expect((await request.allHeaders()).referer).toBe(`${ours.origin}/`);
});
