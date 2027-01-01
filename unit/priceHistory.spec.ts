import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { loadPriceHistory, seriesFor, sparklinePoints, splitCsvLine } from '@/lib/priceHistory';
import { withFiles } from './files';

const HEADER = 'date,roaster,url,weight_g,price,name,variant,roast_type';
const kenya = { url: 'https://shop.sk/kenya', weight_g: 250, roast_type: 'filter' };
// Python's csv writer ends its lines with \r\n.
const load = (...lines: string[]) =>
  withFiles({ 'data/price_history.csv': [HEADER, ...lines, ''].join('\r\n') }, () => loadPriceHistory());

test('splitCsvLine reads quoted commas, quotes and empty fields', () => {
  expect(splitCsvLine('a,"Kenya, AA ""Top""",,7.5,')).toEqual(['a', 'Kenya, AA "Top"', '', '7.5', '']);
});

test('no history file means no history', () => {
  expect(withFiles({}, () => loadPriceHistory()).size).toBe(0);
});

test('a series is in date order, whatever the order of the file', () => {
  const history = load(
    '2026-03-05,goriffee,https://shop.sk/kenya,250,9.5,"Kenya, AA",,',
    '2026-03-01,goriffee,https://shop.sk/kenya,250,10,"Kenya, AA",,',
  );
  expect(seriesFor(history, kenya)).toEqual([
    { date: '2026-03-01', price: 10 },
    { date: '2026-03-05', price: 9.5 },
  ]);
});

test('rows from before the variant and roast columns still count, and broken rows are skipped', () => {
  const history = load(
    '2026-03-01,goriffee,https://shop.sk/kenya,250,10,Kenya AA',
    '',
    '2026-03-02,goriffee,https://shop.sk/kenya,250,,Kenya AA,,',
    '2026-03-03,goriffee,https://shop.sk/kenya,big,10,Kenya AA,,',
    '2026-03-04,goriffee',
  );
  expect(seriesFor(history, kenya)).toEqual([
    { date: '2026-03-01', price: 10 },
  ]);
});

test('weights, variants and roasts keep their own prices', () => {
  const history = load(
    '2026-03-01,goriffee,https://shop.sk/kenya,250,10,Kenya AA,,',
    '2026-03-01,goriffee,https://shop.sk/kenya,1000,30,Kenya AA,,',
    '2026-03-01,goriffee,https://shop.sk/kenya,250,11,Kenya AA,Mletá,',
    '2026-03-02,goriffee,https://shop.sk/kenya,250,12,Kenya AA,,espresso',
  );
  const prices = (over: object) => seriesFor(history, { ...kenya, ...over }).map((p) => p.price);
  expect(prices({})).toEqual([10]);
  expect(prices({ weight_g: 1000 })).toEqual([30]);
  expect(prices({ variant: 'Mletá' })).toEqual([11]);
  // Recorded without a roast: applies to both. Recorded with one: only to it.
  expect(prices({ roast_type: 'espresso' })).toEqual([10, 12]);
  expect(prices({ roast_type: null })).toEqual([10]);
  expect(prices({ url: 'https://shop.sk/peru' })).toEqual([]);
});

test('two prices for one day drop the series, a repeated row does not', () => {
  const day = '2026-03-01,goriffee,https://shop.sk/kenya,250';
  expect(seriesFor(load(`${day},10,Kenya AA,,`, `${day},12,Kenya AA,,`), kenya)).toEqual([]);
  expect(seriesFor(load(`${day},10,Kenya AA,,`, `${day},10,Kenya AA,,`), kenya)).toHaveLength(1);
});

test('Sunday cutoff happens before the different-prices check', () => {
  withFiles(
    {
      'data/price_history.csv': [
        HEADER,
        '2027-01-03,goriffee,https://shop.sk/kenya,250,10,Kenya AA,,',
        '2027-01-04,goriffee,https://shop.sk/kenya,250,12,Kenya AA,,',
      ].join('\n'),
    },
    () => {
      const history = loadPriceHistory('data/price_history.csv', '2027-01-03');
      expect(seriesFor(history, kenya)).toEqual([{ date: '2027-01-03', price: 10 }]);
    },
  );
});

test('the sparkline is higher where the price is higher, and flat when it never moved', () => {
  const points = (...prices: number[]) => sparklinePoints(prices.map((price) => ({ date: '', price })), 50, 10, 0);
  expect(points(10, 12, 11)).toBe('0.0,10.0 25.0,0.0 50.0,5.0');
  expect(points(10, 10)).toBe('0.0,10.0 50.0,10.0');
  expect(points(10)).toBe('0.0,10.0');
});

test('a changed history file is read again', () => {
  withFiles({ 'data/price_history.csv': HEADER }, () => {
    expect(loadPriceHistory().size).toBe(0);
    fs.writeFileSync('data/price_history.csv', `${HEADER}\n2026-03-01,goriffee,https://shop.sk/kenya,250,10,Kenya AA,,`);
    fs.utimesSync('data/price_history.csv', 1, 1);
    expect(loadPriceHistory().size).toBe(1);
  });
});
