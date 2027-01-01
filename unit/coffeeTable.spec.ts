import { test, expect } from '@playwright/test';
import {
  NO_FILTERS,
  daysSince,
  firstPer,
  groupByCoffee,
  isDataStale,
  isRowStale,
  mergeSamePacks,
  packRows,
  priceBins,
  rulerEnd,
  rulerPrices,
  searchFromView,
  sizeOptions,
  uniqueOptions,
  unpackRows,
  viewFromSearch,
  visibleCoffees,
  type PackData,
  type TableRowData,
} from '@/lib/coffeeTable';
import { ROAST_NOT_STATED } from '@/lib/coffees';
import { isTasteSearch, type Lang } from '@/lib/i18n';

const sent = (url: string, over: Partial<PackData> = {}): PackData => ({
  name: url,
  url,
  roaster: 'Goriffee',
  origin: 'Kenya',
  blendComposition: '',
  process: 'washed',
  decaf: false,
  stock: null,
  roast: 'filter',
  variant: '',
  weight: 250,
  price: 10,
  lastSeen: '2026-03-10',
  since: null,
  moved: null,
  priceUnclear: false,
  best: false,
  set: false,
  ...over,
});
const pack = (url: string, over: Partial<TableRowData> = {}): TableRowData => ({
  ...unpackRows(packRows([sent(url, over)]), 'en')[0],
  id: `${url}-${over.weight}`,
  per100g: 4,
  ...over,
});

type View = Parameters<typeof visibleCoffees>[1];
const show = (rows: TableRowData[], view: Partial<View> = {}, lang: Lang = 'en') =>
  visibleCoffees(rows, { query: '', filters: NO_FILTERS, floor: null, limit: null, all: true, sort: { key: 'per100g', dir: 'asc' }, ...view }, lang);
const urls = (rows: TableRowData[], view?: Partial<View>, lang?: Lang) => show(rows, view, lang).map((c) => c.url);

test('packs arrive in the browser unchanged, with what it can work out itself', () => {
  const rows = [
    sent('a', { name: 'Quote " & <b>', since: '2026-01-01', moved: { first: 9, points: '1,2 3,4' } }),
    sent('a', { name: 'Quote " & <b>', weight: null, stock: 'pre-order' }),
    sent('b', { origin: '', process: 'anaerobic', roast: ROAST_NOT_STATED }),
    sent('a'),
  ];
  const unpacked = unpackRows(packRows(rows), 'sk');
  expect(unpacked).toHaveLength(4);
  unpacked.forEach((row, i) => expect(row).toMatchObject({ ...rows[i] }));
  expect(unpacked[0]).toMatchObject({ id: '0', originLabel: 'Keňa', processLabel: 'Mokré', processVariant: 'washed', roastLabel: 'Filter', stockLabel: null, per100g: 4 });
  expect(unpacked[1]).toMatchObject({ id: '1', stockLabel: 'Predobjednávka', per100g: null });
  expect(unpacked[2]).toMatchObject({ originLabel: null, processLabel: 'Anaeróbne', processVariant: 'process', roastLabel: 'Praženie neuvedené' });
  expect(unpackRows(packRows([]), 'en')).toEqual([]);
});

test('packs that differ only in grind or roast level are one option', () => {
  const moved = { first: 9, points: '1,2 3,4' };
  const santos = [250, 500, 1000].flatMap((weight) =>
    ['bledé', 'tmavé', 'bledé'].map((variant) => sent('santos', { weight, price: weight / 25, variant, since: '2026-01-01', moved })));
  expect(mergeSamePacks(santos)).toEqual([250, 500, 1000].flatMap((weight) =>
    ['bledé', 'tmavé'].map((variant) => sent('santos', { weight, price: weight / 25, variant, since: '2026-01-01', moved }))));

  // Another roast type, price or coffee stays apart, and a pack left alone keeps its text.
  const apart = [
    sent('a', { variant: 'zrnková' }),
    sent('a', { variant: 'zrnková', roast: 'espresso' }),
    sent('b', { variant: 'zrnková' }),
  ];
  expect(mergeSamePacks(apart)).toEqual(apart);
  // Also when the packs alike don't follow each other.
  const mleta = sent('a', { variant: 'mletá' });
  expect(mergeSamePacks([...apart, mleta])).toEqual([...apart, mleta]);
});

test('same weight, roast and text keep the lowest price', () => {
  expect(
    mergeSamePacks([
      sent('blend', { weight: 220, price: 8.3, variant: 'bledé' }),
      sent('blend', { weight: 220, price: 8.0, variant: 'bledé' }),
      sent('blend', { weight: 220, price: 8.5, variant: 'tmavé' }),
    ]).map((p) => [p.weight, p.price, p.variant]),
  ).toEqual([
    [220, 8, 'bledé'],
    [220, 8.5, 'tmavé'],
  ]);
});

test('packs with another displayed text stay apart even at the same weight', () => {
  expect(
    mergeSamePacks([
      sent('kenya', { weight: 220, price: 12.8, variant: 'bledé' }),
      sent('kenya', { weight: 220, price: 12.8, variant: 'tmavé' }),
      sent('kenya', { weight: 220, price: 12.5, variant: 'bledé' }),
      sent('kenya', { weight: 500, price: 25, variant: 'bledé' }),
      sent('kenya', { weight: 500, price: 25, variant: 'tmavé' }),
    ]).map((p) => [p.weight, p.price, p.variant]),
  ).toEqual([
    [220, 12.5, 'bledé'],
    [220, 12.8, 'tmavé'],
    [500, 25, 'bledé'],
    [500, 25, 'tmavé'],
  ]);
});

test('the ruler counts prices per half euro, with the dearest in the last bin', () => {
  expect(priceBins([0.2, 0.5, 0.99, 7], 2)).toEqual([1, 2, 0, 1]);
});

test('the ruler ends above all but the dearest 1%, and at least one', () => {
  const usual = Array.from({ length: 198 }, (_, i) => 2 + i / 20);
  expect(rulerEnd([...usual, 35, 38])).toBe(15);
  expect(rulerEnd([4, 5, 38])).toBe(5);
  expect(rulerEnd([16, 20, 32])).toBe(20);
  expect(rulerEnd([4])).toBe(5);
  expect(rulerEnd([])).toBe(5);
});

test('a coffee is one row at its cheapest pack, with every pack as an option', () => {
  const small = pack('kenya', { weight: 250, price: 10, per100g: 4 });
  const big = pack('kenya', { weight: 1000, price: 30, per100g: 3, roast: 'espresso', roastLabel: 'Espresso' });
  const [coffee, ...rest] = groupByCoffee([big, small]);
  expect(rest).toEqual([]);
  expect(coffee).toMatchObject({ id: 'kenya', weight: 1000, price: 30, per100g: 3, roastLabel: 'Espresso / Filter' });
  expect(coffee.options).toEqual([small, big]);
});

test('an unclear price never leads the row when a clear one exists', () => {
  const [coffee] = groupByCoffee([
    pack('kenya', { weight: 3000, per100g: 1, priceUnclear: true }),
    pack('kenya', { weight: 250, per100g: 4 }),
  ]);
  expect(coffee).toMatchObject({ weight: 250, per100g: 4, priceUnclear: false });
});

test('search looks at the coffee and its roaster, without diacritics or case', () => {
  const rows = [pack('a', { name: 'Žltý Bourbon' }), pack('b', { roaster: 'Pražiareň Žufaňa' }), pack('c')];
  expect(urls(rows, { query: ' zlty ' })).toEqual(['a']);
  expect(urls(rows, { query: 'ŽUFANA' })).toEqual(['b']);
  expect(urls(rows, { query: 'nothing' })).toEqual([]);
  expect(urls(rows, { query: '  ' })).toEqual(['a', 'b', 'c']);
});

test('choices in one filter add up, separate filters narrow', () => {
  const rows = [
    pack('kenya'),
    pack('brazil', { origin: 'Brazil', process: 'natural' }),
    pack('peru', { origin: 'Peru', process: '' }),
  ];
  expect(urls(rows, { filters: { ...NO_FILTERS, origin: ['Kenya', 'Brazil'] } })).toEqual(['kenya', 'brazil']);
  expect(urls(rows, { filters: { ...NO_FILTERS, origin: ['Kenya', 'Brazil'], process: ['natural'] } })).toEqual(['brazil']);
  expect(urls(rows, { filters: { ...NO_FILTERS, roaster: ['Other'] } })).toEqual([]);
});

test('the roast filter finds or leaves out coffees without a stated roast', () => {
  const rows = [pack('stated'), pack('unstated', { roast: ROAST_NOT_STATED, roastLabel: 'Roast not stated' })];
  const ids = (roast: string[]) => show(rows, { filters: { ...NO_FILTERS, roast } }).map((c) => c.id);
  expect(ids([]).sort()).toEqual(['stated', 'unstated']);
  expect(ids(['not-stated'])).toEqual(['unstated']);
  expect(ids(['filter', 'espresso'])).toEqual(['stated']);
});

test('the roast filter picks among the packs of a coffee sold in both roasts', () => {
  const rows = [
    pack('both', { weight: 1000, per100g: 3 }),
    pack('both', { weight: 250, per100g: 4, roast: 'espresso', roastLabel: 'Espresso' }),
  ];
  expect(show(rows)[0].options).toHaveLength(2);
  const [coffee] = show(rows, { filters: { ...NO_FILTERS, roast: ['espresso'] } });
  expect(coffee).toMatchObject({ id: 'both', per100g: 4, roastLabel: 'Espresso' });
  expect(coffee.options).toHaveLength(1);
});

test('each pack falls in one size, and a page offers only the sizes it has', () => {
  const weights = [250, 251, 500, 501, 1000, 1001, null];
  const rows = unpackRows(packRows(weights.map((weight) => sent('a', { weight }))), 'en');
  expect(rows.map((r) => r.size)).toEqual(['250', '500', '500', '1000', '1000', 'over-1000', '']);
  expect(sizeOptions(rows, 'en').map((o) => o.value)).toEqual(['250', '500', '1000', 'over-1000']);
  expect(sizeOptions([rows[5], rows[6], rows[0]], 'sk')).toEqual([
    { value: '250', label: 'do 250 g' },
    { value: 'over-1000', label: 'nad 1 kg' },
  ]);
});

test('with a size chosen a coffee is shown at its pack of that size', () => {
  const rows = unpackRows(
    packRows([
      sent('both', { weight: 250, price: 10 }),
      sent('both', { weight: 1000, price: 30 }),
      sent('big', { weight: 1000, price: 20 }),
      sent('middle', { weight: 500, price: 25 }),
    ]),
    'en',
  );
  const sized = (...size: string[]) => show(rows, { filters: { ...NO_FILTERS, size } });
  const [coffee, ...rest] = sized('250');
  expect(rest).toEqual([]);
  expect(coffee).toMatchObject({ url: 'both', weight: 250, price: 10, per100g: 4 });
  expect(coffee.options).toHaveLength(1);
  // Two sizes add up.
  expect(sized('250', '500').map((c) => [c.url, c.weight])).toEqual([['both', 250], ['middle', 500]]);
  expect(sized('250', '1000').find((c) => c.url === 'both')).toMatchObject({ weight: 1000, options: [{}, {}] });
});

test('the ruler of chosen packs has one clear price per coffee, capsules only on their own page', () => {
  const rows = [
    pack('dear', { per100g: 8 }),
    pack('both', { per100g: 5 }),
    pack('both', { per100g: 4, roast: 'espresso' }),
    pack('unclear', { per100g: 1, priceUnclear: true }),
    pack('no weight', { weight: null, per100g: null }),
    pack('capsule', { per100g: 20, roast: 'nespresso' }),
    pack('drip', { per100g: 15, roast: 'drip-bag' }),
  ];
  expect(rulerPrices(rows, false)).toEqual([4, 8]);
  expect(rulerPrices(rows, true)).toEqual([4, 8, 15, 20]);
});

test('the price limit judges the cheapest pack, keeps its options, and leaves out unclear prices', () => {
  const rows = [
    pack('kenya', { weight: 1000, per100g: 3 }),
    pack('kenya', { weight: 250, per100g: 5 }),
    pack('dear', { per100g: 6 }),
    pack('unclear', { per100g: 1, priceUnclear: true }),
    pack('no weight', { weight: null, per100g: null }),
  ];
  const within = show(rows, { limit: 3 });
  expect(within.map((c) => c.url)).toEqual(['kenya']);
  expect(within[0].options).toHaveLength(2);
  expect(urls(rows)).toHaveLength(4);
});

test('unclear and weightless coffees are counted once by every place', () => {
  const rows = [
    pack('clear', { per100g: 6 }),
    pack('unclear', { per100g: 1, priceUnclear: true }),
    pack('no weight', { weight: null, per100g: null }),
  ];
  const view = { query: '', filters: NO_FILTERS, all: true, sort: { key: 'per100g' as const, dir: 'asc' as const } };

  expect(visibleCoffees(rows, { ...view, floor: null, limit: null }, 'en').length).toBe(3);
  expect(visibleCoffees(rows, { ...view, floor: 5, limit: 8 }, 'en').length).toBe(1);
});

test('rows without a value stay last in both directions', () => {
  const rows = [
    pack('dear', { per100g: 6 }),
    pack('none', { per100g: null }),
    pack('cheap', { per100g: 3 }),
    pack('unclear', { per100g: 1, priceUnclear: true }),
  ];
  expect(urls(rows)).toEqual(['cheap', 'dear', 'none', 'unclear']);
  expect(urls(rows, { sort: { key: 'per100g', dir: 'desc' } })).toEqual(['dear', 'cheap', 'none', 'unclear']);
});

test('numbers sort as numbers', () => {
  const rows = [pack('a', { weight: 1000 }), pack('b', { weight: 250 })];
  expect(urls(rows, { sort: { key: 'weight', dir: 'asc' } })).toEqual(['b', 'a']);
});

test('text sorts by the label on screen, in the order of the language', () => {
  const rows = [
    pack('ivory', { origin: 'Ivory Coast', originLabel: 'Pobrežie Slonoviny', name: 'Čierny vrch' }),
    pack('kenya', { origin: 'Kenya', originLabel: 'Keňa', name: 'Cuba Libre' }),
  ];
  expect(urls(rows, { sort: { key: 'origin', dir: 'asc' } }, 'sk')).toEqual(['kenya', 'ivory']);
  expect(urls(rows, { sort: { key: 'origin', dir: 'desc' } }, 'sk')).toEqual(['ivory', 'kenya']);
  // Č is a letter of its own after C in Slovak, and just a C in English.
  expect(urls(rows, { sort: { key: 'name', dir: 'asc' } }, 'sk')).toEqual(['kenya', 'ivory']);
  expect(urls(rows, { sort: { key: 'name', dir: 'asc' } }, 'en')).toEqual(['ivory', 'kenya']);
});

test('taste searches match both languages and accents are optional', () => {
  for (const query of ['ovocná', 'ovocna', 'ovocné pour', 'čokoládová', 'cokoladova', 'chocolate', 'nutty']) {
    expect(isTasteSearch(query)).toBe(true);
  }
  for (const query of ['', 'Kenya', 'Brazil', 'coffee']) {
    expect(isTasteSearch(query)).toBe(false);
  }
});

test('filter options are listed once, by label, without empty ones', () => {
  const rows = [
    pack('1', { origin: 'China', originLabel: 'Čína' }),
    pack('2', { origin: 'Brazil', originLabel: 'Brazília' }),
    pack('3', { origin: 'China', originLabel: 'Čína' }),
    pack('4', { origin: '', originLabel: null }),
  ];
  expect(uniqueOptions(rows, 'origin', 'sk')).toEqual([
    { value: 'Brazil', label: 'Brazília' },
    { value: 'China', label: 'Čína' },
  ]);
  expect(uniqueOptions(rows, 'roaster', 'sk')).toEqual([{ value: 'Goriffee', label: 'Goriffee' }]);
});

test('ages count from the day, and an unreadable date is not old', () => {
  const now = Date.parse('2026-03-10T12:00:00Z');
  expect(daysSince('2026-03-08', now)).toBe(2.5);
  expect(daysSince('someday', now)).toBe(0);
});

test('a price is stale after three weeks, or when it missed the last update of an overdue table', () => {
  const on = (day: string) => Date.parse(`${day}T12:00:00Z`);
  const seen = (lastSeen: string) => pack('a', { lastSeen });

  expect(isDataStale('2026-03-10', on('2026-03-17'))).toBe(false);
  expect(isDataStale('2026-03-10', on('2026-03-18'))).toBe(true);
  expect(isDataStale('', on('2026-03-18'))).toBe(false);

  expect(isRowStale(seen('2026-02-20'), '2026-03-10', on('2026-03-10'))).toBe(false);
  expect(isRowStale(seen('2026-02-10'), '2026-03-10', on('2026-03-10'))).toBe(true);
  expect(isRowStale(seen(''), '2026-03-10', on('2026-03-10'))).toBe(false);
  // Nothing checked for two months: only the row that was already behind is marked.
  expect(isRowStale(seen('2026-03-10'), '2026-03-10', on('2026-05-10'))).toBe(false);
  expect(isRowStale(seen('2026-03-01'), '2026-03-10', on('2026-05-10'))).toBe(true);
});

test('a filtered table survives the trip through its address', () => {
  const rows = [pack('a', { roaster: 'Pražiareň Rýdze' }), pack('b', { origin: 'Peru', weight: 2000 })];
  const view = { query: 'geša & co', filters: { ...NO_FILTERS, size: ['250', 'over-1000'], roaster: ['Pražiareň Rýdze'], origin: ['Kenya', 'Peru'] }, floor: 2, limit: 6.5, all: true };
  expect(viewFromSearch(searchFromView(view), rows)).toEqual(view);
  expect(searchFromView({ query: ' ', filters: NO_FILTERS, floor: null, limit: null, all: false })).toBe('');
  // Someone else's parameters stay, old filters don't.
  expect(searchFromView({ query: '', filters: NO_FILTERS, floor: null, limit: null, all: false }, '?utm_source=x&roaster=Old&show=all')).toBe('?utm_source=x');
});

test('an address with unknown or broken values filters by nothing', () => {
  expect(viewFromSearch('?roaster=Closed&process=&max=abc&show=some', [pack('a')])).toEqual({ query: '', filters: NO_FILTERS, floor: null, limit: null, all: false });
  expect(viewFromSearch('?min=8&max=5', [pack('a')])).toMatchObject({ floor: 5, limit: 8 });
  expect(viewFromSearch('?max=-1&min=x', [pack('a')])).toMatchObject({ floor: null, limit: null });
});

test('the search matches every word in the name, the roaster, the country, the process, the roast or decaf', () => {
  const rows = unpackRows(packRows([sent('a', { name: 'Žltý Bourbon' }), sent('b', { name: 'Kenya look-alike', roaster: 'Other', origin: 'Peru' })]), 'sk');
  expect(urls(rows, { query: 'zlty goriffee' })).toEqual(['a']);
  expect(urls(rows, { query: 'keňa' })).toEqual(['a']);
  expect(urls(rows, { query: ' kenya ' }).sort()).toEqual(['a', 'b']);
  expect(urls(rows, { query: 'goriffee peru' })).toEqual([]);

  const packs = packRows([
    sent('washed', { origin: 'Ethiopia' }),
    sent('natural', { origin: 'Ethiopia', process: 'natural', roast: ROAST_NOT_STATED }),
    sent('decaf', { origin: 'Peru', process: '', decaf: true, roast: 'espresso' }),
  ]);
  for (const lang of ['en', 'sk'] as const) {
    const found = (query: string) => urls(unpackRows(packs, lang), { query }, lang);
    expect(found('washed ethiopia')).toEqual(['washed']);
    expect(found('ethiopia premyta')).toEqual(['washed']);
    expect(found('suché')).toEqual(['natural']);
    expect(found('bez kofeinu')).toEqual(['decaf']);
    expect(found('decaf espresso')).toEqual(['decaf']);
    for (const typed of ['stated', 'neuvedené']) expect(found(typed)).toEqual([]);
  }
  expect(urls(unpackRows(packs, 'sk'), { query: 'etiopia premyta' }, 'sk')).toEqual(['washed']);
});

test('the search knows which stated roast a way of brewing needs, in both languages', () => {
  const packs = packRows([
    sent('filter', { roast: 'filter' }),
    sent('espresso', { roast: 'espresso' }),
    sent('nespresso', { roast: 'nespresso' }),
    sent('drip-bag', { roast: 'drip-bag' }),
    sent('not-stated', { roast: ROAST_NOT_STATED }),
  ]);
  const words = {
    filter: ['filter', 'V60', 'Aeropress', 'French press', 'filter machine', 'prekvapkávač', 'prekvapkavac'],
    espresso: ['moka', 'moka pot', 'moka kanvička', 'moka kanvicka', 'espresso machine', 'kávovar', 'kavovar'],
    nespresso: ['capsules', 'kapsuly', 'kapsule'],
  };
  for (const lang of ['en', 'sk'] as const) {
    for (const [roast, typed] of Object.entries(words)) {
      for (const query of typed) expect(urls(unpackRows(packs, lang), { query }, lang), query).toEqual([roast]);
    }
    // Part of "prekvapkávač" and "kávovar", but not what they mean.
    for (const query of ['káva', 'kávova', 'kvapka']) expect(urls(unpackRows(packs, lang), { query }, lang), query).toEqual([]);
  }
});

test('firstPer keeps the first item of each kind, in order', () => {
  expect(firstPer(['a1', 'a2', 'b1', 'a3', 'c1'], (s) => s[0])).toEqual(['a1', 'b1', 'c1']);
});

const perRoaster = (rows: TableRowData[], view: Partial<View> = {}) => show(rows, { all: false, ...view }).map((c) => [c.url, c.more]);

test('the list opens with the cheapest coffee of each roaster, after the filters and price limits', () => {
  const rows = [
    pack('a dear', { roaster: 'A', per100g: 6, origin: 'Peru' }),
    pack('a cheap', { roaster: 'A', per100g: 3 }),
    pack('a middle', { roaster: 'A', per100g: 4 }),
    pack('a middle', { roaster: 'A', per100g: 5 }),
    pack('b', { roaster: 'B', per100g: 2 }),
  ];
  expect(perRoaster(rows)).toEqual([['b', 0], ['a cheap', 2]]);
  expect(perRoaster(rows, { filters: { ...NO_FILTERS, origin: ['Peru'] } })).toEqual([['a dear', 0]]);
  expect(perRoaster(rows, { floor: 4 })).toEqual([['a middle', 1]]);
  // Another order sorts the same coffees.
  expect(perRoaster(rows, { sort: { key: 'name', dir: 'asc' } })).toEqual([['a cheap', 2], ['b', 0]]);
  expect(perRoaster(rows, { all: true })).toHaveLength(4);
});

test('a set or an unclear price stands for its roaster only when nothing else of it matches', () => {
  const rows = [
    pack('a set', { roaster: 'A', per100g: 1, set: true }),
    pack('a unclear', { roaster: 'A', per100g: 1, priceUnclear: true }),
    pack('a coffee', { roaster: 'A', per100g: 9, origin: 'Peru' }),
    pack('b unclear', { roaster: 'B', per100g: 1, priceUnclear: true }),
    pack('b no weight', { roaster: 'B', weight: null, per100g: null }),
    pack('c', { roaster: 'C', per100g: 10 }),
  ];
  // Without a clear price a roaster comes last.
  expect(perRoaster(rows)).toEqual([['a coffee', 2], ['c', 0], ['b unclear', 1]]);
  expect(perRoaster(rows, { filters: { ...NO_FILTERS, origin: ['Kenya'] } })).toEqual([['a set', 1], ['c', 0], ['b unclear', 1]]);
});

test('a chosen roaster or a typed text shows all that matches', () => {
  const rows = [pack('a1', { roaster: 'A' }), pack('a2', { roaster: 'A' }), pack('b', { roaster: 'B' })];
  expect(perRoaster(rows, { filters: { ...NO_FILTERS, roaster: ['A'] } })).toEqual([['a1', 0], ['a2', 0]]);
  expect(perRoaster(rows, { query: 'kenya' })).toHaveLength(3);
  expect(perRoaster(rows, { query: ' ' })).toHaveLength(2);
});
