import { test, expect } from '@playwright/test';
import { ORIGIN_LABELS } from '@/lib/i18n';
import { flattenProducts } from '@/lib/coffees';
import { buildPosts, flag, trendDay } from '@/lib/instagram';
import { catalogue, product, withFiles } from './files';

const now = Date.parse('2026-03-12T00:00:00Z');
const post = (products: object[], slug: string) =>
  withFiles(catalogue(products), () => buildPosts('en', 'coffee.example', now)).find((p) => p.slug === slug)!;
const at = (url: string, price: number, over: object = {}) =>
  product({ url: `https://shop.sk/${url}`, name: url, packaging: [{ weight_g: 100, price }], ...over });

test('every country has a flag', () => {
  expect(flag('Kenya')).toBe('🇰🇪');
  expect(Object.keys(ORIGIN_LABELS).filter((o) => flag(o) === '🌍')).toEqual(['Blend']);
});

test('a price list has one coffee per roaster, its cheapest, and no price older than three weeks', () => {
  const rows = post([at('dear', 9), at('cheap', 5), at('old', 1, { last_seen: '2026-02-01' })], 'cheapest-filter').rows;
  expect(rows.map((r) => [r.name, r.value])).toEqual([['cheap', '€5.00']]);
});

test('a price list leaves out sets of several coffees', () => {
  const products = [at('SET 4x80g', 2), at('Spoznaj 5 káv na filter', 3), at('Spoznaj 3 kávy', 3), at('Daily Filter', 4)];
  expect(post(products, 'cheapest-filter').rows.map((r) => r.name)).toEqual(['Daily Filter']);
});

test('the price of an origin is the median, and a coffee sold in both roasts counts once', () => {
  const both = [at('a', 4), at('a', 4, { roast_type: 'espresso' })];
  const { rows } = post([...both, at('b', 6), at('c', 20), at('d', 5, { roast_type: 'nespresso' })], 'origin-prices');
  expect(rows.map((r) => r.value)).toEqual(['€6.00']);
});

const later = Date.parse('2027-02-10T00:00:00Z');
const seen = { last_seen: '2027-02-10' };
const history = (...rows: [day: string, url: string, price: number][]) => ({
  'data/price_history.csv': ['date,roaster,url,weight_g,price', ...rows.map(([day, url, price]) => `${day},goriffee,https://shop.sk/${url},100,${price}`)].join('\n'),
});
const trends = (products: object[], slug: string, past: Record<string, string>, monthAgo: object[] = []) => {
  const before = withFiles(catalogue(monthAgo), flattenProducts);
  const posts = withFiles({ ...catalogue(products), ...past }, () => buildPosts('en', 'coffee.example', later, before));
  return posts.find((p) => p.slug === slug)!.rows.map((r) => r.trend);
};

test('the filter list leaves out blends for espresso and milk, the espresso list keeps them', () => {
  const names = ['CAPPUCCINO BLEND', '65/35', 'Zmes 70:30', 'Uganda 100% robusta'];
  const products = [...names, 'Daily Filter 100% Arabica'].flatMap((n) => [at(n, 3), at(n, 3, { roast_type: 'espresso', url: `https://shop.sk/e-${n}` })]);
  const listed = (slug: string) => withFiles(catalogue(products), () => buildPosts('en', 'coffee.example', now)).find((p) => p.slug === slug)!.rows[0].name;
  expect(listed('cheapest-filter')).toBe('Daily Filter 100% Arabica');
  expect(listed('cheapest-espresso')).toBe('CAPPUCCINO BLEND');
});

test('a price is compared with the one a week ago, and a coffee unknown then has no trend', () => {
  const past = history(['2027-01-01', 'a', 4], ['2027-02-08', 'a', 5], ['2027-02-08', 'b', 4]);
  expect(trends([at('a', 5, seen)], 'cheapest-filter', past)).toEqual(['▲ 1.00']);
  expect(trends([at('a', 4, seen)], 'cheapest-filter', history(['2027-01-01', 'a', 4]))).toEqual(['=']);
  expect(trends([at('b', 4, seen)], 'cheapest-filter', past)).toEqual([undefined]);
});

test('the price trend of an origin compares the same coffees', () => {
  const urls = ['a', 'b', 'c', 'd', 'e'];
  const past = history(...urls.map((u): [string, string, number] => ['2027-01-01', u, 6]), ['2027-02-01', 'new', 90]);
  const products = [...urls.map((u) => at(u, 5, seen)), at('new', 90, seen)];
  expect(trends(products, 'origin-prices', past)).toEqual(['▼ 1.00']);
  expect(trends(products.slice(1), 'origin-prices', past)).toEqual([undefined]);
});

test('the number of coffees is compared with a month ago', () => {
  expect(trends([at('a', 5, seen), at('b', 5, seen)], 'origins', {}, [at('a', 5)])).toEqual(['▲ 1']);
  expect(trends([at('a', 5, seen)], 'origins', {})).toEqual([undefined]);
});

test('nothing is compared with the time before the shops were read reliably', () => {
  const on = (last_seen: string) => withFiles(catalogue([product({ last_seen })]), () => [trendDay('weekly'), trendDay('monthly')]);
  expect(on('2027-01-04')).toEqual([null, null]);
  expect(on('2027-01-05')).toEqual(['2026-12-29', null]);
  expect(on('2027-01-28')).toEqual(['2027-01-21', '2026-12-29']);
});

test('old data makes no posts', () => {
  expect(() => post([at('old', 1, { last_seen: '2026-01-01' })], 'origins')).toThrow('21 days');
});
