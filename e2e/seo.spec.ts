import { test, expect, type APIRequestContext } from '@playwright/test';
import { SHARE_CARDS } from '../src/lib/share';

// The built files, read as text: the browser would follow the language redirect.
const get = async (request: APIRequestContext, url: string) => {
  // Addresses name the public domain; the preview server answers for it here.
  const response = await request.get(new URL(url).pathname);
  expect(response.status(), url).toBe(200);
  return response;
};
const locs = (xml: string) => [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

test('every page names its own address, its other language, a share image and true structured data', async ({ request }) => {
  const sitemap = await (await request.get('/sitemap-0.xml')).text();
  const pages = locs(sitemap);
  expect(pages.length).toBeGreaterThan(80);
  const images = new Set<string>();

  for (const page of pages) {
    const html = await (await get(request, page)).text();
    const head = html.slice(0, html.indexOf('</head>'));
    const tags = head.match(/<(?:link|meta)\s[^>]*>/g) ?? [];

    const canonicals = tags.filter((t) => attr(t, 'rel') === 'canonical').map((t) => attr(t, 'href'));
    expect(canonicals, page).toEqual([page]);

    const pageUrl = new URL(page);
    const isSk = pageUrl.pathname === '/sk/' || pageUrl.pathname.startsWith('/sk/');
    const enUrl = new URL(pageUrl);
    if (isSk) enUrl.pathname = enUrl.pathname.replace(/^\/sk(?=\/|$)/, '') || '/';
    const skUrl = new URL(enUrl);
    skUrl.pathname = `/sk${enUrl.pathname === '/' ? '/' : enUrl.pathname}`;
    const en = enUrl.href;
    const sk = skUrl.href;
    const languages = tags.filter((t) => attr(t, 'hreflang')).map((t) => [attr(t, 'hreflang'), attr(t, 'href')]);
    expect(languages, page).toEqual([['en', en], ['sk', sk], ['x-default', en]]);
    expect(pages, page).toContain(isSk ? en : sk);

    const og = Object.fromEntries(tags.filter((t) => attr(t, 'property')).map((t) => [attr(t, 'property'), attr(t, 'content')]));
    expect(og['og:url'], page).toBe(page);
    expect(og['og:title'], page).toBeTruthy();
    expect(og['og:description'], page).toBeTruthy();
    expect(og['og:locale'], page).toBe(isSk ? 'sk_SK' : 'en_GB');
    expect(og['og:image'], page).toContain(isSk ? '-sk.png' : '-en.png');
    images.add(og['og:image']!);

    const scripts = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)];
    expect(scripts.length, page).toBe(1);
    const graph: { '@type': string }[] = JSON.parse(scripts[0][1])['@graph'];
    expect(graph.map((node) => node['@type']), page).toContain(/^\/(?:sk\/)?$/.test(pageUrl.pathname) ? 'WebSite' : 'BreadcrumbList');
    // We sell nothing, and know no ratings and often no stock.
    expect(scripts[0][1], page).not.toMatch(/"(seller|offeredBy|availability|review|aggregateRating)"/);
  }

  // Every card, in both languages.
  expect(images.size).toBe(2 * Object.keys(SHARE_CARDS).length);
  for (const image of images) {
    const png = await (await get(request, image)).body();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)], image).toEqual([1200, 630]);
  }
});

test('the address a page names never includes its query string', async ({ page }) => {
  await page.goto('/coffees/?process=washed&utm_source=x');
  await expect(page.locator('#result-count')).not.toBeEmpty();
  const addresses = await page
    .locator('link[rel="canonical"], link[rel="alternate"][hreflang], meta[property="og:url"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('href') ?? el.getAttribute('content')!));
  expect(addresses).toHaveLength(5);
  for (const address of addresses) expect(address).toMatch(/\/(sk\/)?coffees\/$/);
});

test('the 404 page stays out of search results and claims no address', async ({ request }) => {
  const html = await (await request.get('/404.html')).text();
  expect(html).toContain('<meta name="robots" content="noindex">');
  expect(html).not.toMatch(/rel="canonical"|<link[^>]+hreflang/);
});

test('llms.txt is published and every link on this site works', async ({ request }) => {
  const text = await (await request.get('/llms.txt')).text();
  expect(text).toMatch(/^# Slovak Coffee Map\n/);
  const site = new URL(locs(await (await request.get('/sitemap-0.xml')).text())[0]).origin;
  const links = [...text.matchAll(/\]\((.*?)\)/g)].map((m) => m[1]).filter((url) => url.startsWith(site));
  expect(links.length).toBeGreaterThan(20);
  for (const link of links) await get(request, link);
});

test('custom-domain files advertise the canonical host', async ({ request }) => {
  const cname = await request.get('/CNAME');
  expect(cname.ok()).toBe(true);
  expect((await cname.text()).trim()).toBe('slovakcoffeemap.info');

  const robots = await request.get('/robots.txt');
  expect(robots.ok()).toBe(true);
  expect(await robots.text()).toContain('Sitemap: https://slovakcoffeemap.info/sitemap-index.xml');
});

// Both scripts work out the language from the address, so they need the base.
test('the chosen language carries over to the next page and to a missing one', async ({ page }) => {
  await page.goto('/coffees/');
  await page.getByRole('button', { name: /^Language/ }).click();
  await page.getByRole('menuitemradio', { name: /Slovensky/ }).click();
  await expect(page).toHaveURL(/\/sk\/coffees\/$/);
  await page.goto('/map/');
  await expect(page).toHaveURL(/\/sk\/map\/$/);

  // The preview server has its own 404 page; GitHub Pages answers with ours.
  await page.route('**/sk/missing/', async (route) => route.fulfill({ response: await route.fetch({ url: new URL('/404.html', page.url()).href }) }));
  await page.goto('/sk/missing/');
  await expect(page.locator('h1')).toHaveText('Stránka neexistuje', { useInnerText: true });
  await expect(page.locator('.nf-actions a').first()).toHaveAttribute('href', '/sk/coffees/');
});
