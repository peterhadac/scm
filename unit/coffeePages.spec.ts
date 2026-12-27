import { test, expect } from '@playwright/test';
import { coffeeJsonLd, coffeePaths, coffeeSlug, comparableCoffees, listCoffees, listRoasters, packName, roasterJsonLd, type Coffee } from '@/lib/coffeePages';
import type { CoffeeRow } from '@/lib/coffees';
import { firstNames, priceSteps } from '@/lib/priceHistory';
import { catalogue, product, withFiles } from './files';

const HISTORY = 'date,roaster,url,weight_g,price,name,variant,roast_type,correction\r\n';
const files = (products: object[], { history = '', status = {} }: { history?: string; status?: object } = {}) => ({
  ...catalogue(products),
  'data/price_history.csv': HISTORY + history,
  'data/scrape_status.yaml': JSON.stringify(status),
});
const paths = (products: object[], history?: string) =>
  Object.fromEntries(withFiles(files(products, { history }), listCoffees).map((c) => [c.main.url, c.path]));

for (const [url, slug] of [
  ['https://shop.sk/kenya-aa/', 'kenya-aa'],
  ['https://shop.sk/en/products/kenya-aa?variant=1#top', 'kenya-aa'],
  ['https://shop.sk/%C5%BElt%C3%A1-k%C3%A1va', 'zlta-kava'],
  ['https://shop.sk/žltá_káva', 'zlta-kava'],
  // PrestaShop: the number of the product and of its chosen option.
  ['https://shop.sk/kava/17524-19877-uganda-red-pearl.html', 'uganda-red-pearl'],
  ['https://shop.sk/kava/17524-uganda-red-pearl.html', 'uganda-red-pearl'],
  ['https://shop.sk/9-grams-gingerbread-200g/', '9-grams-gingerbread-200g'],
  // Three sizes of one coffee differ only in the number before the name.
  ['https://shop.sk/polozka/7570/mozaika-100/', 'mozaika-100-7570'],
  // Nothing in these to read: the first recorded name instead.
  ['https://shop.sk/coffee/38c516be-acf4-4d6d-b465-4752f2a110af', 'prvy-nazov'],
  ['https://shop.sk/p/1234', 'prvy-nazov'],
  ['https://shop.sk/', 'prvy-nazov'],
  ['nonsense', 'prvy-nazov'],
  ['https://shop.sk/100%-arabika', '100-arabika'],
]) {
  test(`the address of ${url} ends in ${slug}`, () => expect(coffeeSlug(url, 'Prvý názov')).toBe(slug));
}

test('an address survives a new name, a new price and a shop that moved', () => {
  const before = paths([product()]);
  expect(before).toEqual({ 'https://shop.sk/kenya': '/roasters/goriffee/kenya/' });
  expect(paths([product({ name: 'Keňa AA 2027', packaging: [{ weight_g: 250, price: 99 }] })])).toEqual(before);
  expect(paths([product({ url: 'https://www.shop.sk/obchod/kenya/' })])).toEqual({ 'https://www.shop.sk/obchod/kenya/': '/roasters/goriffee/kenya/' });
});

test('where the shop has only a number, the first recorded name counts, not today’s', () => {
  const history = '2026-01-01,goriffee,https://shop.sk/p/1,250,10,Keňa\r\n2026-02-01,goriffee,https://shop.sk/p/1,250,11,Keňa nová úroda\r\n';
  expect(paths([product({ url: 'https://shop.sk/p/1', name: 'Keňa nová úroda' })], history)).toEqual({ 'https://shop.sk/p/1': '/roasters/goriffee/kena/' });
});

test('of two coffees with one address, the first recorded keeps it whatever their order', () => {
  const history = ['1', '2'].map((n) => `2026-01-0${n},goriffee,https://shop.sk/p/${n},250,10,Keňa\r\n`).join('');
  const coffees = ['1', '2'].map((n) => product({ url: `https://shop.sk/p/${n}`, name: 'Keňa' }));
  const result = paths(coffees, history);
  expect(result['https://shop.sk/p/1']).toBe('/roasters/goriffee/kena/');
  expect(result['https://shop.sk/p/2']).toMatch(/^\/roasters\/goriffee\/kena-[0-9a-f]{6}\/$/);
  expect(paths(coffees.toReversed(), history)).toEqual(result);
});

test('87 roasters with the same 20 names, half of them without readable addresses, share no address', () => {
  const coffees = Array.from({ length: 87 }, (_, r) =>
    Array.from({ length: 20 }, (_, i) => ({
      name: `Brazília ${i % 7}`,
      roasterSlug: `roaster-${r}`,
      url: r % 2 ? `https://shop-${r}.sk/brazilia-${i}` : `https://shop-${r}.sk/p/${i}`,
    })),
  ).flat();
  expect(new Set(coffeePaths(coffees, new Map()).values()).size).toBe(87 * 20);
});

test('in the real data every coffee has one readable address of its own', () => {
  const coffees = listCoffees();
  expect(coffees.length).toBeGreaterThan(100);
  expect(new Set(coffees.map((c) => c.path)).size).toBe(coffees.length);
  for (const { path } of coffees) expect(path).toMatch(/^\/roasters\/[a-z0-9-]+\/[a-z0-9]+(-[a-z0-9]+)*\/$/);
  // Everything ever recorded keeps its address when it stands alone.
  const names = firstNames();
  for (const { main, path } of coffees) {
    const [alone] = coffeePaths([{ url: main.url, name: main.name, roasterSlug: path.split('/')[2] }], names).values();
    expect(path.startsWith(alone.slice(0, -1))).toBe(true);
  }
});

test('a coffee sold in both roasts is one page, and a pack at one price is one row', () => {
  const [coffee, ...rest] = withFiles(
    files([
      product({ packaging: [{ weight_g: 1000, price: 30 }, { weight_g: 250, price: 10 }] }),
      product({ roast_type: 'espresso', packaging: [{ weight_g: 250, price: 10 }, { weight_g: 1000, price: 28 }] }),
    ]),
    listCoffees,
  );
  expect(rest).toEqual([]);
  expect(coffee.roasts).toEqual(['filter', 'espresso']);
  expect(coffee.main).toMatchObject({ weight_g: 1000, price: 28 });
  expect(coffee.packs.map((p) => [p.row.weight_g, p.row.price, p.roasts])).toEqual([
    [250, 10, ['filter', 'espresso']],
    [1000, 28, ['espresso']],
    [1000, 30, ['filter']],
  ]);
});

test('a probable scrape error is unclear, and never the cheapest pack', () => {
  const [some, all] = withFiles(
    files([
      product({ packaging: [{ weight_g: 250, price: 10 }, { weight_g: 500, price: 12 }, { weight_g: 1000, price: 12 }] }),
      product({ url: 'https://shop.sk/all', packaging: [{ weight_g: 250, price: 10 }, { weight_g: 1000, price: 10 }] }),
    ]),
    listCoffees,
  );
  expect(some.unclear).toBe(false);
  expect(some.main.weight_g).toBe(250);
  expect(some.packs.map((p) => p.unclear)).toEqual([false, true, true]);
  expect(all.unclear).toBe(true);
});

test('a sold-out coffee keeps its page but is not in its roaster’s list', () => {
  const data = files([product({ stock_status: 'out-of-stock' }), product({ url: 'https://shop.sk/peru' }), product({ url: 'https://shop.sk/half', status: 'incomplete' })], {
    status: { goriffee: { status: 'ok', last_run: '2026-03-11' } },
  });
  expect(withFiles(data, listCoffees).map((c) => [c.main.url, c.soldOut])).toEqual([['https://shop.sk/kenya', true], ['https://shop.sk/peru', false]]);
  const [roaster] = withFiles(data, listRoasters);
  expect(roaster.coffees.map((c) => c.main.url)).toEqual(['https://shop.sk/peru']);
  expect(roaster).toMatchObject({ path: '/roasters/goriffee/', heldBack: 1, lastRead: '2026-03-11' });
});

test('a roaster has a page before its shop was ever read, and its last good day after a failed run', () => {
  const [fresh] = withFiles({ ...files([]), 'data/products.yaml': '{}' }, listRoasters);
  expect(fresh).toMatchObject({ coffees: [], heldBack: 0, lastRead: '', lastRun: undefined });
  const [failing] = withFiles(files([product()], { status: { goriffee: { status: 'failed', last_run: '2026-03-20' } } }), listRoasters);
  expect(failing.lastRead).toBe('2026-03-10');
});

const row = (over: Partial<CoffeeRow>): CoffeeRow => ({
  name: '', roaster: 'Other', origin: 'Kenya', process: null, roast_type: 'filter', price: 10, weight_g: 250, url: String(over.price), last_seen: '', ...over,
});
const coffee = (over: Partial<Coffee> = {}): Coffee => ({
  path: '', main: row({ roaster: 'Goriffee' }), unclear: false, soldOut: false, roasts: ['filter'], packs: [], ...over,
});
const urls = ({ cheaper, others }: ReturnType<typeof comparableCoffees>) => [cheaper.map((c) => c.url), others.map((c) => c.url)];

test('comparable coffees: same origin near this price first, then the closest price', () => {
  const candidates = [
    row({ price: 4 }), // the same origin, but under half the price
    row({ price: 7 }),
    row({ price: 9.9, origin: 'Brazil' }),
    row({ price: 9.8, origin: 'Brazil' }),
    row({ price: 10, origin: 'Peru' }),
    row({ price: 19 }),
    row({ price: 10.1, origin: 'Brazil' }),
  ];
  expect(urls(comparableCoffees(coffee(), candidates))).toEqual([['7', '9.9'], ['19', '10']]);
});

test('comparable coffees share the roast and decaf, and come from other roasters, once each', () => {
  const candidates = [
    row({ url: 'espresso', roast_type: 'espresso' }),
    row({ url: 'own', roaster: 'Goriffee' }),
    row({ url: 'decaf', is_decaffeinated: true }),
    row({ url: 'both' }),
    row({ url: 'both', roast_type: 'espresso', price: 11 }),
    row({ url: 'capsule', roast_type: 'nespresso' }),
  ];
  expect(urls(comparableCoffees(coffee(), candidates))).toEqual([[], ['both']]);
  expect(urls(comparableCoffees(coffee({ roasts: ['filter', 'espresso'] }), candidates))).toEqual([[], ['espresso', 'both']]);
  // Roast not stated: any bag of beans, never capsules.
  expect(urls(comparableCoffees(coffee({ roasts: [null] }), candidates))).toEqual([[], ['espresso', 'both']]);
  // 4.00 and 3.998 are both shown as €4.00.
  expect(urls(comparableCoffees(coffee(), [row({ price: 9.995 }), row({ price: 9.95 })]))).toEqual([['9.95'], ['9.995']]);
  // Without a price of its own nothing can be called cheaper.
  expect(comparableCoffees(coffee({ unclear: true }), [row({ price: 1 })]).cheaper).toEqual([]);
});

test('structured data offers only what is on sale at a price we trust', () => {
  const [clear, unclear, soldOut] = withFiles(
    files([
      product({ packaging: [{ weight_g: 250, price: 10 }, { weight_g: 500, price: 12 }, { weight_g: 1000, price: 12 }] }),
      product({ url: 'https://shop.sk/unclear', packaging: [{ weight_g: 250, price: 10 }, { weight_g: 1000, price: 10 }] }),
      product({ url: 'https://shop.sk/gone', stock_status: 'out-of-stock' }),
    ]),
    () => listCoffees().map(coffeeJsonLd),
  );
  expect(clear).toEqual({
    '@type': 'Product',
    name: 'Kenya AA',
    url: 'https://shop.sk/kenya',
    brand: { '@type': 'Brand', name: 'Goriffee' },
    offers: { '@type': 'Offer', price: '10.00', priceCurrency: 'EUR', url: 'https://shop.sk/kenya' },
  });
  expect(unclear).not.toHaveProperty('offers');
  expect(soldOut).not.toHaveProperty('offers');
});

test('a roaster’s structured data names 20 coffees at their address here, and counts all', () => {
  const many = Array.from({ length: 25 }, (_, i) => product({ url: `https://shop.sk/kenya-${i}`, packaging: [{ weight_g: 250, price: 10 + i }] }));
  const [organization, list] = withFiles(files(many), () => roasterJsonLd(listRoasters()[0], (path) => `https://site.sk${path}`));
  expect(organization).toMatchObject({ '@type': 'Organization', name: 'Goriffee' });
  expect(list).toMatchObject({ numberOfItems: 25 });
  expect(list).toHaveProperty('itemListElement.length', 20);
  expect((list as { itemListElement: object[] }).itemListElement[0]).toEqual({ '@type': 'ListItem', position: 1, name: 'Kenya AA', url: 'https://site.sk/roasters/goriffee/kenya-0/' });
  expect(roasterJsonLd(withFiles(files([]), listRoasters)[0], (path) => path)).toHaveLength(1);
});

test('packName drops the option’s name and a repeated weight', () => {
  expect(packName(row({ variant: 'Zomlieť kávu?: Zrnková káva' }))).toBe('250 g, Zrnková káva');
  expect(packName(row({ variant: '250g' }))).toBe('250 g');
  expect(packName(row({}))).toBe('250 g');
});

test('priceSteps draws only real changes, across the time until the last read', () => {
  const steps = priceSteps(
    [{ date: '2026-01-01', price: 10 }, { date: '2026-01-05', price: 10 }, { date: '2026-01-06', price: 12 }, { date: '2026-01-11', price: 11 }],
    '2026-01-21',
  );
  expect(steps.marks.map(({ x, y }) => [x, y])).toEqual([[0, 100], [25, 0], [50, 50]]);
  expect(steps).toMatchObject({ high: 12, low: 10, line: 'M0 100H25V0H50V50H100' });
  expect(priceSteps([{ date: '2026-01-01', price: 10 }], '2026-01-01').line).toBe('M0 0H100');
});
