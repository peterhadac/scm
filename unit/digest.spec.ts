import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { buildDigest, changesByCoffee, finishedWeeks, loadSavedWeek, type PriceChange } from '@/lib/digest';
import { saveWeeks } from '../scripts/save-weeks';
import { catalogue, product, withFiles } from './files';

// The window is the 7 days ending today: 4 to 10 March.
const NOW = new Date('2026-03-10T12:00:00Z');

// Each coffee: its prices by day, as recorded; the last one is today's.
function digest(coffees: Record<string, [date: string, price: number][]>, extra: object[] = []) {
  const line = (url: string, [date, price]: [string, number]) => `${date},goriffee,${url},250,${price},Kenya AA,,`;
  return withFiles(
    {
      ...catalogue([
        ...Object.entries(coffees).map(([url, prices]) =>
          product({ url, name: url, packaging: [{ weight_g: 250, price: prices.at(-1)![1] }] }),
        ),
        ...extra,
      ]),
      'data/price_history.csv': [
        'date,roaster,url,weight_g,price,name,variant,roast_type',
        ...Object.entries(coffees).flatMap(([url, prices]) => prices.map((p) => line(url, p))),
      ].join('\n'),
    },
    () => buildDigest(NOW),
  );
}

const summary = (changes: PriceChange[]) => changes.map((c) => [c.row.url, c.prevPrice, c.row.price, c.date]);

test('compares today with the price that applied when the week began', () => {
  const d = digest({
    cheaper: [['2026-02-01', 14], ['2026-03-01', 12], ['2026-03-05', 11], ['2026-03-08', 10]],
    dearer: [['2026-03-01', 10], ['2026-03-04', 13]],
    // Changed the day before the window opened.
    before: [['2026-02-01', 10], ['2026-03-03', 8]],
    // Went up and came back.
    back: [['2026-03-01', 10], ['2026-03-05', 12], ['2026-03-07', 10]],
  });
  expect([d.from, d.to]).toEqual(['2026-03-04', '2026-03-10']);
  expect(summary(d.drops)).toEqual([['cheaper', 12, 10, '2026-03-08']]);
  expect(summary(d.rises)).toEqual([['dearer', 10, 13, '2026-03-04']]);
  expect(d.newCoffees).toEqual([]);
});

test('a coffee is new when its first price falls inside the week', () => {
  const old: [string, number][] = [['2026-03-01', 10]];
  const d = digest({ a: old, b: old, c: old, arrival: [['2026-03-05', 10], ['2026-03-06', 9]] });
  expect(d.newCoffees.map((c) => [c.row.url, c.date])).toEqual([['arrival', '2026-03-05']]);
  expect(d.isBaseline).toBe(false);
  // Its first week isn't a price change.
  expect(d.drops).toEqual([]);
});

test('a refilled catalogue is not a week of news', () => {
  const d = digest({ a: [['2026-03-05', 10]], b: [['2026-03-05', 10]], c: [['2026-03-01', 10]] });
  expect(d.isBaseline).toBe(true);
  expect(d.newCoffees).toEqual([]);
});

// Known since before the week, and added in it. Each has a coffee first read in the week.
test('the coffees of a roaster added this week are not new, and hide no others', () => {
  const read = (known: string[], added: string[]) => {
    const first = (url: string) => (url.startsWith('old') ? '2026-03-01' : '2026-03-05');
    return withFiles(
      {
        'roasters.yaml': JSON.stringify({ roasters: [{ slug: 'known', name: 'Known' }, { slug: 'added', name: 'Added' }] }),
        'data/products.yaml': JSON.stringify({ known: known.map((url) => product({ url })), added: added.map((url) => product({ url })) }),
        'data/price_history.csv': [
          'date,roaster,url,weight_g,price,name,variant,roast_type',
          ...known.map((url) => `${first(url)},known,${url},250,10,K,,`),
          ...added.map((url) => `${first(url)},added,${url},250,10,K,,`),
        ].join('\n'),
      },
      () => buildDigest(NOW),
    );
  };
  const d = read(['old1', 'old2', 'old3', 'arrival'], ['x', 'y', 'z']);
  expect(d.newCoffees.map((c) => c.row.url)).toEqual(['arrival']);
  expect(d).toMatchObject({ isBaseline: false, hasNewRoasters: true });

  // The added roaster's coffees don't dilute a refill of the known one either.
  expect(read(['old1', 'a', 'b'], ['x', 'y', 'z', 'q', 'r', 's'])).toMatchObject({ isBaseline: true, newCoffees: [] });
  expect(read(['old1', 'old2'], [])).toMatchObject({ isBaseline: false, hasNewRoasters: false });
  // The very first run: no roaster was known.
  expect(read(['a'], ['x'])).toMatchObject({ isBaseline: true, newCoffees: [] });
});

test('the coffees of a roaster we could read again are not new, a few at a small one are', () => {
  // Each roaster: how many of its coffees were first read in the week, of how many.
  const roasters = { reread: [6, 15], small: [4, 10], big: [6, 40] };
  const coffees = Object.entries(roasters).flatMap(([slug, [fresh, all]]) =>
    Array.from({ length: all }, (_, i) => ({ slug, url: `${slug}${i}`, first: i < fresh ? '2026-03-05' : '2026-03-01' })),
  );
  const d = withFiles(
    {
      'roasters.yaml': JSON.stringify({ roasters: Object.keys(roasters).map((slug) => ({ slug, name: slug })) }),
      'data/products.yaml': JSON.stringify(
        Object.fromEntries(Object.keys(roasters).map((slug) => [slug, coffees.filter((c) => c.slug === slug).map(({ url }) => product({ url }))])),
      ),
      'data/price_history.csv': [
        'date,roaster,url,weight_g,price,name,variant,roast_type',
        ...coffees.map(({ slug, url, first }) => `${first},${slug},${url},250,10,K,,`),
      ].join('\n'),
    },
    () => buildDigest(NOW),
  );
  const listed = (roaster: string) => d.newCoffees.filter((c) => c.row.roaster === roaster).length;
  expect([listed('reread'), listed('small'), listed('big')]).toEqual([0, 4, 6]);
  expect(d).toMatchObject({ isBaseline: false, hasNewRoasters: true });
});

test('a size that comes back does not make its coffee new or change its price', () => {
  // A roaster with enough other coffees, so that an arrival would be news.
  const coffees = ['a', 'b', 'c'].map((url) => product({ url }));
  const size = (url: string, weight_g: number, price: number) => product({ url, packaging: [{ weight_g, price }] });
  const d = withFiles(
    {
      // Each has its 250 g sold out. The kilo of the first was never in stock before.
      ...catalogue([...coffees, size('first', 1000, 30), size('again', 1000, 30)]),
      'data/price_history.csv': [
        'date,roaster,url,weight_g,price,name,variant,roast_type',
        ...['a', 'b', 'c', 'first', 'again'].map((url) => `2026-02-01,goriffee,${url},250,10,K,,`),
        '2026-02-01,goriffee,again,1000,30,K,,',
        '2026-03-05,goriffee,first,1000,30,K,,',
      ].join('\n'),
    },
    () => buildDigest(NOW),
  );
  expect([d.newCoffees, d.drops, d.rises]).toEqual([[], [], []]);
});

test('a roaster whose earlier prices were all corrected this week is still a known one', () => {
  const d = withFiles(
    {
      ...catalogue(['a', 'b', 'c', 'arrival'].map((url) => product({ url }))),
      'data/price_history.csv': [
        'date,roaster,url,weight_g,price,name,variant,roast_type,correction',
        ...['a', 'b', 'c'].flatMap((url) => [`2026-02-01,goriffee,${url},250,7,K,,,`, `2026-03-05,goriffee,${url},250,10,K,,,1`]),
        '2026-03-05,goriffee,arrival,250,10,K,,,',
      ].join('\n'),
    },
    () => buildDigest(NOW),
  );
  expect(d.newCoffees.map((c) => c.row.url)).toEqual(['arrival']);
  expect(d.hasNewRoasters).toBe(false);
});

test('a coffee sold in both roasts is one change', () => {
  const d = digest(
    { both: [['2026-03-01', 12], ['2026-03-05', 10]] },
    [product({ url: 'both', roast_type: 'espresso' })],
  );
  expect(d.drops).toHaveLength(1);
});

test('grind variants count as one pack in a price change', () => {
  const d = withFiles(
    {
      ...catalogue([
        product({
          url: 'uganda',
          packaging: [
            { weight_g: 250, price: 9, variant: 'Zomlieť kávu?: Zrnková káva' },
            { weight_g: 250, price: 9, variant: 'Mletá káva na filter (V60, Chemex)' },
          ],
        }),
      ]),
      'data/price_history.csv': [
        'date,roaster,url,weight_g,price,name,variant,roast_type',
        '2026-03-01,goriffee,uganda,250,10,Uganda,Zomlieť kávu?: Zrnková káva,',
        '2026-03-05,goriffee,uganda,250,9,Uganda,Zomlieť kávu?: Zrnková káva,',
        '2026-03-01,goriffee,uganda,250,10,Uganda,Mletá káva na filter (V60, Chemex),',
        '2026-03-05,goriffee,uganda,250,9,Uganda,Mletá káva na filter (V60, Chemex),',
      ].join('\n'),
    },
    () => buildDigest(NOW),
  );
  expect(d.drops).toHaveLength(1);
  expect(d.drops[0].row.variant).toBe('Zomlieť kávu?: Zrnková káva');
});

test('grinds with different prices count as one pack, at the cheapest price', () => {
  const known = ['a', 'b', 'c', 'd', 'e', 'f'];
  const week = (url: string, before: boolean) =>
    withFiles(
      {
        ...catalogue([
          ...known.map((k) => product({ url: k })),
          product({
            url,
            packaging: [
              { weight_g: 220, price: 12.3, variant: 'Mletá káva' },
              { weight_g: 220, price: 12, variant: 'Zrnková káva' },
            ],
          }),
        ]),
        'data/price_history.csv': [
          'date,roaster,url,weight_g,price,name,variant,roast_type',
          ...known.map((k) => `2026-03-01,goriffee,${k},250,10,Known,,`),
          ...(before ? [`2026-03-01,goriffee,${url},220,12.8,X,Mletá káva,`, `2026-03-01,goriffee,${url},220,12.5,X,Zrnková káva,`] : []),
          `2026-03-05,goriffee,${url},220,12.3,X,Mletá káva,`,
          `2026-03-05,goriffee,${url},220,12,X,Zrnková káva,`,
        ].join('\n'),
      },
      () => buildDigest(NOW),
    );
  expect(week('cheaper', true).drops.map((c) => [c.prevPrice, c.row.price])).toEqual([[12.5, 12]]);
  expect(week('new', false).newCoffees.map((c) => c.row.price)).toEqual([12]);
});

// The scraper marks the first price of a coffee that was hidden until now as a correction.
test('a coffee now shown without its roast is no news, but its next price change is', () => {
  const week = (rows: string[], roast_types: (string | null)[]) =>
    withFiles(
      {
        ...catalogue([
          ...['a', 'b', 'c'].map((url) => product({ url })),
          ...roast_types.map((roast_type) => product({ url: 'shown', roast_type, packaging: [{ weight_g: 250, price: 9 }] })),
        ]),
        'data/price_history.csv': [
          'date,roaster,url,weight_g,price,name,variant,roast_type,correction',
          ...['a', 'b', 'c'].map((url) => `2026-02-01,goriffee,${url},250,10,K,,,`),
          ...rows,
        ].join('\n'),
      },
      () => buildDigest(NOW),
    );
  const appeared = '2026-03-05,goriffee,shown,250,9,K,,,1';
  // Never recorded before, recorded at another price, and with a roast found the next day.
  for (const d of [
    week([appeared], [null]),
    week(['2026-02-01,goriffee,shown,250,7,K,,,', appeared], [null]),
    week([appeared], ['filter', 'espresso']),
  ]) {
    expect([d.newCoffees, d.drops, d.rises]).toEqual([[], [], []]);
  }
  const later = week(['2026-02-20,goriffee,shown,250,12,K,,,1', '2026-03-06,goriffee,shown,250,9,K,,,'], [null]);
  expect(summary(later.drops)).toEqual([['shown', 12, 9, '2026-03-06']]);
});

// The 500 g bag's old price was misread. The filter roast was corrected, and the espresso roast read only later.
test('a roast first read after the other was corrected has not changed its price', () => {
  const d = withFiles(
    {
      ...catalogue([
        ...['a', 'b', 'c'].map((url) => product({ url })),
        ...['filter', 'espresso'].map((roast_type) => product({ url: 'split', roast_type, packaging: [{ weight_g: 500, price: 21.9 }] })),
      ]),
      'data/price_history.csv': [
        'date,roaster,url,weight_g,price,name,variant,roast_type,correction',
        ...['a', 'b', 'c'].map((url) => `2026-02-01,goriffee,${url},250,10,K,,,`),
        '2026-02-01,goriffee,split,500,11.5,K,,,',
        '2026-03-03,goriffee,split,500,21.9,K,,filter,1',
        '2026-03-05,goriffee,split,500,21.9,K,,espresso,',
      ].join('\n'),
    },
    () => buildDigest(NOW),
  );
  expect([d.newCoffees, d.drops, d.rises]).toEqual([[], [], []]);
});

test('a corrected coffee that is later sold in one roast still reports its price changes', () => {
  const d = withFiles(
    {
      ...catalogue([...['a', 'b', 'c'].map((url) => product({ url })), product({ url: 'joined', roast_type: 'filter', packaging: [{ weight_g: 500, price: 25 }] })]),
      'data/price_history.csv': [
        'date,roaster,url,weight_g,price,name,variant,roast_type,correction',
        ...['a', 'b', 'c'].map((url) => `2026-02-01,goriffee,${url},250,10,K,,,`),
        '2026-01-01,goriffee,joined,500,11.5,K,,,',
        '2026-02-01,goriffee,joined,500,21.9,K,,filter,1',
        '2026-02-10,goriffee,joined,500,21.9,K,,,',
        '2026-03-05,goriffee,joined,500,25,K,,,',
      ].join('\n'),
    },
    () => buildDigest(NOW),
  );
  expect(summary(d.rises)).toEqual([['joined', 21.9, 25, '2026-03-05']]);
});

test('without any history there is nothing to report', () => {
  const d = withFiles(catalogue([product()]), () => buildDigest(NOW));
  expect(d).toMatchObject({ hasHistory: false, isBaseline: false, newCoffees: [], drops: [], rises: [] });
});

test('changesByCoffee joins the bag sizes, the biggest move first', () => {
  const change = (url: string, weight_g: number, prevPrice: number, price: number) =>
    ({ row: { url, weight_g, price }, prevPrice, date: '2026-03-05' }) as PriceChange;
  const grouped = changesByCoffee([
    change('small', 250, 10, 9.5),
    // The same 25% cut on two bags: the bigger one leads.
    change('big', 250, 11.5, 8.63),
    change('big', 1000, 46, 34.5),
    change('big', 500, 20, 19),
  ]);
  expect(grouped.map((bags) => bags.map((c) => [c.row.url, c.row.weight_g]))).toEqual([
    [['big', 1000], ['big', 250], ['big', 500]],
    [['small', 250]],
  ]);
});

test('finished weeks use ISO Monday-to-Sunday boundaries across the year', () => {
  expect(finishedWeeks(new Date('2027-01-01T12:00:00Z'))).toEqual([]);
  expect(finishedWeeks(new Date('2027-01-04T00:00:00Z')).map(({ key, from, to }) => [key, from, to])).toEqual([
    ['2026-53', '2026-12-28', '2027-01-03'],
  ]);
  expect(finishedWeeks(new Date('2027-01-11T00:00:00Z')).map(({ key, from, to }) => [key, from, to])).toEqual([
    ['2026-53', '2026-12-28', '2027-01-03'],
    ['2027-1', '2027-01-04', '2027-01-10'],
  ]);
});

test('a saved week stays unchanged when later prices are added', () => {
  withFiles(
    {
      ...catalogue([product({ url: 'https://shop.sk/gone', name: 'Gone Coffee' })]),
      'data/price_history.csv': [
        'date,roaster,url,weight_g,price,name,variant,roast_type,correction',
        '2026-12-20,goriffee,https://shop.sk/gone,250,12,Gone Coffee,,filter,',
        '2027-01-03,goriffee,https://shop.sk/gone,250,9,Gone Coffee,,filter,',
      ].join('\n'),
    },
    () => {
      saveWeeks(new Date('2027-01-05T00:00:00Z'));
      const before = loadSavedWeek('2026-53');
      fs.appendFileSync('data/price_history.csv', '\n2027-01-04,goriffee,https://shop.sk/gone,250,6,Gone Coffee,,filter,\n');
      const after = loadSavedWeek('2026-53');
      expect(after).toEqual(before);
    },
  );
});

test('the week saver leaves an existing file alone', () => {
  withFiles(
    {
      ...catalogue([]),
      'data/price_history.csv': 'date,roaster,url,weight_g,price,name,variant,roast_type,correction\n',
    },
    () => {
      saveWeeks(new Date('2027-01-05T00:00:00Z'));
      fs.writeFileSync('data/weeks/2026-53.json', '{"keep":"this"}\n');
      const before = fs.readFileSync('data/weeks/2026-53.json', 'utf8');
      saveWeeks(new Date('2027-01-05T00:00:00Z'));
      expect(fs.readFileSync('data/weeks/2026-53.json', 'utf8')).toBe(before);
    },
  );
});
