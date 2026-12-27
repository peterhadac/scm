import { test, expect } from '@playwright/test';
import { formatEur, type Lang } from '../src/lib/i18n';
import { bigRoaster, poorCoffee, richCoffee, smallRoaster, unreadRoaster } from './examples';

for (const [lang, root] of [['en', '/scm'], ['sk', '/scm/sk']] as [Lang, string][]) {
  test(`a coffee’s page leads to the shop and shows every pack (${lang})`, async ({ page }) => {
    for (const { path, main, packs } of [richCoffee, poorCoffee]) {
      await page.goto(root + path);
      await expect(page.locator('main h1')).toHaveText(main.name);
      // The first signpost is the way to the shop.
      const buy = page.locator('main .signpost').first();
      await expect(buy).toHaveAttribute('href', main.url);
      await expect(buy).toContainText(formatEur((main.price / main.weight_g) * 100, lang));
      const rows = page.locator('main tbody tr');
      await expect(rows).toHaveCount(packs.length);
      for (const [i, { row }] of packs.entries()) await expect(rows.nth(i)).toContainText(formatEur(row.price, lang));
      if (!main.process) await expect(page.locator('main dl')).toContainText(lang === 'en' ? 'Not stated' : 'Neuvedené');
      await expect(page.getByRole('navigation').first().getByRole('link', { name: main.roaster })).toHaveAttribute('href', root + path.replace(/[^/]+\/$/, ''));
    }
  });

  test(`a roaster’s page lists its coffees, each with its own page (${lang})`, async ({ page, request }) => {
    await page.goto(root + bigRoaster.path);
    await expect(page.locator('main h1')).toHaveText(bigRoaster.name);
    await expect(page.locator('main .signpost').first()).toHaveAttribute('href', bigRoaster.url);
    const hrefs = await page.locator('main tbody a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    expect(hrefs).toEqual(bigRoaster.coffees.map((c) => root + c.path));
    expect((await request.get(hrefs[0]!)).status()).toBe(200);
  });

  test(`a delisted coffee’s address leads to its roaster (${lang})`, async ({ page }) => {
    expect((await page.goto(`${root}${bigRoaster.path}no-longer-sold/`))?.status()).toBe(404);
    await page.getByRole('link', { name: bigRoaster.name }).click();
    await expect(page).toHaveURL(root + bigRoaster.path);
  });
}

test('the price history says in text what its chart shows', async ({ page }) => {
  await page.goto(`/scm${richCoffee.path}`);
  const chart = page.locator('[data-price-chart]').first();
  test.skip((await chart.count()) === 0, 'no coffee has changed its price yet');
  const drawn = await chart.locator('svg title').allTextContents();
  const written = await chart.locator('ol li').allTextContents();
  expect(written.map((t) => t.replace(/\s+/g, ' '))).toEqual(drawn.map((t) => t.replace(':', '')));
});

test('a roaster without coffees, or whose shop we couldn’t read, says so', async ({ page }) => {
  await page.goto(`/scm${smallRoaster.path}`);
  if (smallRoaster.coffees.length === 0) await expect(page.locator('main')).toContainText('We list no coffee from this roaster right now.');
  if (!unreadRoaster) return;
  await page.goto(`/scm${unreadRoaster.path}`);
  await expect(page.locator('[data-shop-unread]')).toContainText('Our last try to read this shop');
});

test('an old price warns by the visitor’s clock', async ({ page }) => {
  const path = `/scm${richCoffee.path}`;
  const note = page.locator('[data-price-age]');
  const at = (days: number) => new Date(Date.parse(`${richCoffee.main.last_seen}T12:00:00Z`) + days * 86_400_000);
  await page.clock.setFixedTime(at(1));
  await page.goto(path);
  await expect(note).toBeHidden();
  await page.clock.setFixedTime(at(12));
  await page.goto(path);
  await expect(note).toContainText('12 days ago');
});

test('search, origins and the weekly digest lead to pages that exist', async ({ page, request }) => {
  const index = await (await request.get('/scm/sk/search.json')).json();
  expect(index.coffees.map((c: { href: string }) => c.href)).toContain(`/scm/sk${richCoffee.path}`);
  // One with coffees opens the filtered table instead.
  if (smallRoaster.coffees.length === 0) expect(index.roasters.map((r: { href: string }) => r.href)).toContain(`/scm/sk${smallRoaster.path}`);
  await page.goto('/scm/origins/colombia/');
  const links = await page.locator('section[aria-labelledby="by-roaster"] a').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
  await page.goto('/scm/this-week/');
  links.push(...(await page.locator('main .signpost, main .signpost-left, main tbody a').evaluateAll((as) => as.map((a) => a.getAttribute('href')!))));
  expect(links.length).toBeGreaterThan(5);
  for (const href of links) expect((await request.get(href)).status(), href).toBe(200);
});

test('the pages fit a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const { path } of [richCoffee, poorCoffee, bigRoaster, smallRoaster]) {
    await page.goto(`/scm/sk${path}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
  }
});
