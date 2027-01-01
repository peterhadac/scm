import { test, expect } from '@playwright/test';
import { buildStats } from '@/lib/stats';
import { catalogue, product, withFiles } from './files';

const sum = (counts: Record<string, number>) => Object.values(counts).reduce((a, b) => a + b, 0);

test('every published entry is counted once in each breakdown, and nothing else is', () => {
  const files = catalogue([
    product({ url: '1', packaging: [{ weight_g: 250, price: 10 }, { weight_g: 1000, price: 30 }] }),
    product({ url: '2', origin: 'Brazil', roast_type: 'espresso', process: 'natural', packaging: [{ weight_g: 200, price: 7.5 }] }),
    product({ url: '3', origin: 'Brazil', roast_type: 'espresso', process: null }),
    product({ url: '4', status: 'incomplete', packaging: [{ weight_g: 250, price: 1 }] }),
    product({ url: '5', status: 'not_a_product', packaging: [{ weight_g: 250, price: 2 }] }),
    product({ url: '6', stock_status: 'out-of-stock', packaging: [{ weight_g: 250, price: 99 }] }),
  ]);
  // A roaster that left roasters.yaml, and two whose shops have no coffee yet.
  files['data/products.yaml'] = JSON.stringify({ ...JSON.parse(files['data/products.yaml']), dropped: [product(), product({ status: 'incomplete' })] });
  files['roasters.yaml'] = JSON.stringify({ roasters: [{ slug: 'goriffee' }, { slug: 'new' }, { slug: 'newer' }] });

  const stats = withFiles(files, buildStats);
  expect(stats).toMatchObject({ totalOk: 3, totalIncomplete: 1, totalRoasters: 3, priceRange: { min: 7.5, max: 30 } });
  expect(stats.roastTypeCounts).toEqual({ filter: 1, espresso: 2 });
  expect(sum(stats.roastTypeCounts)).toBe(stats.totalOk);
  // Most common first.
  expect(Object.entries(stats.originCounts)).toEqual([['Brazil', 2], ['Kenya', 1]]);
  expect(sum(stats.originCounts)).toBe(stats.totalOk);
  // The page shows the rest, here one coffee, as "Not stated".
  expect(stats.processCounts).toEqual({ washed: 1, natural: 1 });
});

test('a coffee sold in both roasts is two entries and one coffee', () => {
  const files = catalogue([
    product({ url: '1' }),
    product({ url: '1', roast_type: 'espresso' }),
    product({ url: '1', roast_type: 'nespresso', status: 'incomplete' }),
    product({ url: '2', status: 'incomplete' }),
    product({ url: '2', status: 'incomplete' }),
  ]);
  expect(withFiles(files, buildStats)).toMatchObject({
    totalOk: 2,
    totalCoffees: 1,
    totalCoffeesIncomplete: 1,
    totalRoasters: 1,
    totalRoastersInStock: 1,
    coffeesByOrigin: { Kenya: 1 },
    coffeesByProcess: { washed: 1 },
  });
});

test('a catalogue with no coffees has no prices, not endless ones', () => {
  expect(withFiles(catalogue([]), buildStats)).toMatchObject({ totalOk: 0, totalIncomplete: 0, priceRange: { min: 0, max: 0 } });
});

test('broken and missing products.yaml stop stats builds', () => {
  expect(() => withFiles(
    { ...catalogue([]), 'data/products.yaml': '[unterminated' },
    buildStats,
  )).toThrow('data/products.yaml');

  expect(() => withFiles(
    { 'roasters.yaml': JSON.stringify({ roasters: [] }) },
    buildStats,
  )).toThrow('data/products.yaml');
});

test('broken and missing roasters.yaml stop stats builds', () => {
  expect(() => withFiles(
    { ...catalogue([]), 'roasters.yaml': '[unterminated' },
    buildStats,
  )).toThrow('roasters.yaml');

  expect(() => withFiles(
    { 'data/products.yaml': JSON.stringify({}) },
    buildStats,
  )).toThrow('roasters.yaml');
});
