import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import {
  coffeesByPrice,
  flattenProducts,
  isBag,
  isMultipack,
  isSet,
  per100g,
  priceSuspects,
  safeUrl,
  selectCoffees,
  type CoffeeRow,
  variantLabel,
} from '@/lib/coffees';
import { catalogue, product, withFiles } from './files';

const row = (over: Partial<CoffeeRow> = {}): CoffeeRow => ({
  name: 'Kenya AA',
  roaster: 'Goriffee',
  origin: 'Kenya',
  process: 'washed',
  roast_type: 'filter',
  price: 10,
  weight_g: 250,
  url: 'https://shop.sk/kenya',
  last_seen: '2026-03-10',
  ...over,
});

for (const url of ['https://shop.sk/kava?a=1#b', 'http://shop.sk/', '/coffees/']) {
  test(`safeUrl keeps ${url}`, () => expect(safeUrl(url)).toBe(url));
}

for (const url of [
  'javascript:alert(1)',
  'JavaScript:alert(1)',
  ' \n javascript:alert(1)',
  // Browsers ignore these characters inside a scheme.
  'java\nscript:alert(1)',
  '\u0001javascript:alert(1)',
  'data:text/html,<script>alert(1)</script>',
  'vbscript:msgbox(1)',
  '//evil.example/kava',
  'shop.sk/kava',
  '',
  null,
  undefined,
]) {
  test(`safeUrl refuses ${JSON.stringify(url)}`, () => expect(safeUrl(url)).toBe('#'));
}

test('variantLabel leaves only the meaningful roast or blend text', () => {
  expect([
    ['Zomlieť kávu?: Zrnková káva', ''],
    ['Mletá káva na filter (V60, Chemex)', ''],
    ['jemné mletie, tmavé', 'tmavé'],
    ['bledé, zrno', 'bledé'],
    ['Tmavé (Full City)', 'Tmavé (Full City)'],
    ['omni', 'omni'],
    ['automaticky kavovar', 'automaticky kavovar'],
    ['zmes 50/50', 'zmes 50/50'],
    ['.', ''],
  ].map(([variant]) => variantLabel(variant))).toEqual([
    '',
    '',
    'tmavé',
    'bledé',
    'Tmavé (Full City)',
    'omni',
    'automaticky kavovar',
    'zmes 50/50',
    '',
  ]);
});

test('per100g compares packs of any size', () => {
  expect(per100g(row({ price: 10, weight_g: 250 }))).toBe(4);
  expect(per100g(row({ price: 30, weight_g: 1000 }))).toBe(3);
});

test('flattenProducts gives one row per pack, and only published coffees of listed roasters', () => {
  const files = catalogue([
    product({ packaging: [{ weight_g: 250, price: 10 }, { weight_g: 1000, price: 30, variant: 'Mletá' }, { weight_g: 250, price: 10 }] }),
    product({ status: 'incomplete', url: 'https://shop.sk/incomplete' }),
    product({ status: 'not_a_product', url: 'https://shop.sk/mug' }),
  ]);
  files['data/products.yaml'] = JSON.stringify({ ...JSON.parse(files['data/products.yaml']), dropped: [product({ url: 'https://old.sk/kava' })] });

  const rows = withFiles(files, flattenProducts);
  expect(rows.map((r) => [r.roaster, r.url, r.weight_g, r.price, r.variant])).toEqual([
    ['Goriffee', 'https://shop.sk/kenya', 250, 10, undefined],
    ['Goriffee', 'https://shop.sk/kenya', 1000, 30, 'Mletá'],
  ]);
});

test('flattenProducts reads decaf from the flag or the name, and keeps what a blend is made of', () => {
  const rows = withFiles(
    catalogue([
      product({ url: '1', is_decaffeinated: true }),
      product({ url: '2', name: 'Kolumbia bezkofeínová' }),
      product({ url: '3', name: 'Decaf Peru', is_decaffeinated: false }),
      product({ url: '4', origin: 'Blend', blend: true, blend_origins: ['Brazil', 'India'] }),
    ]),
    flattenProducts,
  );
  expect(rows.map((r) => r.is_decaffeinated)).toEqual([true, true, true, undefined]);
  expect(rows.map((r) => r.blend_origins)).toEqual([undefined, undefined, undefined, ['Brazil', 'India']]);
});

test('flattenProducts leaves out sold-out coffees and marks pre-orders', () => {
  const rows = withFiles(
    catalogue([
      product({ url: '1', stock_status: 'out-of-stock' }),
      product({ url: '2', stock_status: 'pre-order' }),
      product({ url: '3', stock_status: 'in-stock' }),
      product({ url: '4', stock_status: null }),
    ]),
    flattenProducts,
  );
  expect(rows.map((r) => [r.url, r.stock_status])).toEqual([['2', 'pre-order'], ['3', undefined], ['4', undefined]]);
});

test('selectCoffees narrows by roast, origin, blend and decaf together', () => {
  const kenya = row();
  const brazil = row({ origin: 'Brazil', roast_type: 'espresso', is_decaffeinated: true });
  const blend = row({ origin: 'Blend', roast_type: 'espresso' });
  const all = [kenya, brazil, blend];

  expect(selectCoffees(all, {})).toEqual(all);
  expect(selectCoffees(all, { roastType: 'espresso' })).toEqual([brazil, blend]);
  expect(selectCoffees(all, { origin: 'Kenya' })).toEqual([kenya]);
  expect(selectCoffees(all, { blend: true })).toEqual([blend]);
  expect(selectCoffees(all, { decaf: true })).toEqual([brazil]);
  expect(selectCoffees(all, { roastType: 'espresso', blend: true })).toEqual([blend]);
});

test('a coffee without a stated roast is listed, but never as filter or espresso', () => {
  const [listed, ...others] = withFiles(catalogue([product({ roast_type: null, missing_fields: ['roast_type'] })]), flattenProducts);
  expect(others).toEqual([]);
  // coffees.json is these rows: the field stays, as null.
  expect(JSON.parse(JSON.stringify(listed))).toHaveProperty('roast_type', null);

  const all = [listed, row({ url: 'filter' })];
  expect(selectCoffees(all, {})).toHaveLength(2);
  expect(selectCoffees(all, { origin: 'Kenya' })).toHaveLength(2);
  for (const roastType of ['filter', 'espresso', 'nespresso', 'drip-bag'] as const) {
    expect(selectCoffees(all, { roastType })).not.toContain(listed);
  }
  expect([null, 'espresso', 'nespresso', 'drip-bag'].map((roast_type) => isBag(row({ roast_type } as Partial<CoffeeRow>)))).toEqual([true, true, false, false]);
});

for (const name of [
  'Set praženej kávy',
  'Office blend 15 x 1kg | Set praženej kávy',
  'Spoznaj 5 káv na zalievanú',
  'Degustačný balík Travel zrnková káva 4x250g',
  'Degustačný balík Exotic zrnková káva 4x250g',
  'Degustačný balík Blends zrnková káva 4x250g',
  'Degustačný balík Bestseller zrnková káva 4x250g',
  'Mix blendy 4x1kg',
  'Coffee Veronia MIX blendy zrnková káva 4x1kg',
  'Ochutnávkový mix (4x200g)',
  'Ochutnávkový mix čerstvo praženej kávy (4x200g)',
  'Mix čerstvo praženej kávy 3x1kg',
  'Mix espresso káv 5+1',
  'Bezkofeínové Duo',
  'Káva Zlaté Zrnko – Bezkofeínové DUO 400g (Fit káva + Decaf Kolumbia)',
  'Káva Zlaté Zrnko – Spoznaj najpredávanejšie 1000g (Emília, Brazília, Rómeo, India, Otello)',
  'Bundle Filter',
  'Trio Bestseller',
]) {
  test(`isSet knows ${name}`, () => expect(isSet(row({ name }))).toBe(true));
}

for (const name of [
  'Kenya AA',
  'Sunset Blend',
  'Colombia Setenta',
  'Čoko mix',
  'Čoko mix zrnková káva 2x1kg',
  'Strawberry Mix-Shake',
  'Espresso zmes Duo',
  'Duetto',
  'City Blend 5+1',
  'Výhodný balík: 3x Klasické Espresso',
  'Výhodný balík 3x Klasické Espresso',
  'Coffee Veronia Brazília zrnková káva 4x1kg',
  'Výhodné balenie Habesh Offiska 5x1kg',
  'Espresso: zmes výberových káv Hana',
  'Exclusive Blend 50% Arabica + 50% Robusta',
  'Káva Zlaté Zrnko – Emília (Zmes 100% arabika) “Jemná” – Najpredávanejšia',
]) {
  test(`isSet leaves ${name} alone`, () => expect(isSet(row({ name }))).toBe(false));
}

test('isMultipack knows several packs of one coffee, and leaves blends in parts alone', () => {
  for (const name of ['Brazil Santos 5+1', 'Výhodné balenie Habesh Offiska 10x1kg', 'Set espresso Nômad - 4×500 g']) expect(isMultipack(row({ name })), name).toBe(true);
  for (const name of ['Exclusive Blend 50% Arabica + 50% Robusta', 'City Blend 80/20', 'Uganda 1005 Robusta', 'Kenya AA 250 g']) expect(isMultipack(row({ name })), name).toBe(false);
});

test('priceSuspects flags one price for several weights of the same coffee', () => {
  const isSuspect = priceSuspects([
    row({ url: 'a', weight_g: 1000, price: 34 }),
    row({ url: 'a', weight_g: 3000, price: 34 }),
    row({ url: 'a', weight_g: 250, price: 12 }),
    // Another coffee at that price, sold in two roasts and two grinds.
    row({ url: 'b', weight_g: 1000, price: 34 }),
    row({ url: 'b', weight_g: 1000, price: 34, roast_type: 'espresso' }),
    row({ url: 'b', weight_g: 1000, price: 34, variant: 'Mletá' }),
  ]);
  expect(isSuspect({ url: 'a', price: 34 })).toBe(true);
  expect(isSuspect({ url: 'a', price: 12 })).toBe(false);
  expect(isSuspect({ url: 'b', price: 34 })).toBe(false);
  expect(isSuspect({ url: 'unknown', price: 34 })).toBe(false);
});

test('coffeesByPrice lists each coffee once per roast, at its cheapest pack, without probable errors', () => {
  const rows = withFiles(
    catalogue([
      product({ url: 'kenya', packaging: [{ weight_g: 250, price: 10 }, { weight_g: 1000, price: 30 }] }),
      product({ url: 'both', packaging: [{ weight_g: 200, price: 5 }] }),
      product({ url: 'both', roast_type: 'espresso', packaging: [{ weight_g: 200, price: 5 }] }),
      product({ url: 'error', packaging: [{ weight_g: 250, price: 6 }, { weight_g: 3000, price: 6 }] }),
    ]),
    coffeesByPrice,
  );
  expect(rows.map((r) => [r.url, r.roast_type, per100g(r)])).toEqual([
    ['both', 'filter', 2.5],
    ['both', 'espresso', 2.5],
    ['kenya', 'filter', 3],
  ]);
});

test('a changed products.yaml is read again', () => {
  withFiles(catalogue([product()]), () => {
    expect(flattenProducts()[0].name).toBe('Kenya AA');
    fs.writeFileSync('data/products.yaml', catalogue([product({ name: 'Peru' })])['data/products.yaml']);
    fs.utimesSync('data/products.yaml', 1, 1);
    expect(flattenProducts()[0].name).toBe('Peru');
  });
});
