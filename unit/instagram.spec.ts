import { test, expect } from '@playwright/test';
import { ORIGIN_LABELS } from '@/lib/i18n';
import { buildPosts, captionFor, flag, readPast, trendDay } from '@/lib/instagram';
import { catalogue, product, withFiles } from './files';

const now = Date.parse('2026-03-12T00:00:00Z');
const post = (products: object[], slug: string) =>
  withFiles(catalogue(products), () => buildPosts('en', now)).find((p) => p.slug === slug)!;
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
const thenAndNow = (then: object[], products: object[], slug: string, prices = {}) => {
  const past = withFiles(catalogue(then), readPast);
  const posts = withFiles({ ...catalogue(products), ...prices }, () => buildPosts('en', later, { weekly: past, monthly: past }));
  return posts.find((p) => p.slug === slug)!.rows.map((r) => r.trend);
};

test('a price is compared with the one a week ago', () => {
  const prices = history(['2027-01-01', 'a', 4], ['2027-02-08', 'a', 5], ['2027-02-08', 'new', 5]);
  expect(thenAndNow([at('a', 4)], [at('a', 5, seen)], 'cheapest-filter', prices)).toEqual(['▲ 1.00']);
  expect(thenAndNow([at('a', 4)], [at('a', 4, seen)], 'cheapest-filter', history(['2027-01-01', 'a', 4]))).toEqual(['=']);
  expect(thenAndNow([], [at('new', 5, seen)], 'cheapest-filter', prices)).toEqual([undefined]);
  // Off sale a week ago, so its old price says nothing about this week.
  expect(thenAndNow([], [at('a', 5, seen)], 'cheapest-filter', prices)).toEqual([undefined]);
});

test('a price not read this week is not on the weekly list', () => {
  const products = [at('unread', 1, { last_seen: '2027-02-03' }), at('read', 5, seen)];
  const posts = withFiles(catalogue(products), () => buildPosts('en', later));
  expect(posts[0].rows.map((r) => r.name)).toEqual(['read']);
});

test('the price trend of an origin compares the same coffees', () => {
  const urls = ['a', 'b', 'c', 'd', 'e'];
  const prices = history(...urls.map((u): [string, string, number] => ['2027-01-01', u, 6]), ['2027-02-01', 'new', 90]);
  const then = urls.map((u) => at(u, 6));
  const products = [...urls.map((u) => at(u, 5, seen)), at('new', 90, seen)];
  expect(thenAndNow(then, products, 'origin-prices', prices)).toEqual(['▼ 1.00']);
  expect(thenAndNow(then, products.slice(1), 'origin-prices', prices)).toEqual([undefined]);
});

test('the number of coffees is compared with a month ago, without those we only read better now', () => {
  const then = [at('a', 5, { last_seen: '2027-01-10' }), at('b', 5, { status: 'incomplete' })];
  const products = ['a', 'b', 'c'].map((u) => at(u, 5, seen));
  expect(thenAndNow(then, products, 'origins')).toEqual(['▲ 1']);
  expect(thenAndNow([], products, 'origins')).toEqual([undefined]);
  // Nor those we read worse.
  const worse = [at('a', 5, seen), at('b', 5, { ...seen, status: 'incomplete' })];
  expect(thenAndNow([at('a', 5, { last_seen: '2027-01-10' }), at('b', 5, { last_seen: '2027-01-10' })], worse, 'origins')).toEqual(['=']);
  // A roaster that sold only a blend then was read then.
  expect(thenAndNow([at('blend', 5, { origin: 'Blend', last_seen: '2027-01-10' })], [at('a', 5, seen)], 'origins')).toEqual(['▲ 1']);
});

test('a coffee nobody has seen for three weeks is not counted', () => {
  const products = [at('a', 5), at('gone', 5, { last_seen: '2026-01-01' })];
  expect(post(products, 'origins').rows.map((r) => r.value)).toEqual(['1']);
});

test('nothing is compared with the time before the shops were read reliably', () => {
  const on = (last_seen: string) => withFiles(catalogue([product({ last_seen })]), () => [trendDay('weekly'), trendDay('monthly')]);
  expect(on('2027-01-04')).toEqual([null, null]);
  expect(on('2027-01-05')).toEqual(['2026-12-29', null]);
  expect(on('2027-01-28')).toEqual(['2027-01-21', '2026-12-29']);
});

test('pictures posted together share one caption with one question', () => {
  const products = [at('a', 5), at('b', 5, { roast_type: 'espresso' })];
  const posts = withFiles(catalogue(products), () => buildPosts('en', now)).filter((p) => p.cadence === 'weekly');
  const caption = captionFor(posts, 'en', 'coffee.example');
  expect(caption.match(/We compared/g)).toHaveLength(1);
  expect(caption.match(/\?/g)).toHaveLength(1);
  expect(caption).toContain('Every coffee and price: coffee.example\n');
});

test('old data makes no posts', () => {
  expect(() => post([at('old', 1, { last_seen: '2026-01-01' })], 'origins')).toThrow('21 days');
});
