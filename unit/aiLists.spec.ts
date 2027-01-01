import { expect, test } from '@playwright/test';
import { buildAiList, isFruityCoffee } from '@/lib/aiLists';
import { type CoffeeRow } from '@/lib/coffees';

const row = (over: Partial<CoffeeRow> = {}): CoffeeRow => ({
  name: 'Kenya AA',
  roaster: 'Goriffee',
  origin: 'Kenya',
  process: 'washed',
  roast_type: 'filter',
  price: 10,
  weight_g: 250,
  url: 'https://shop.sk/kenya',
  last_seen: '2027-01-01',
  ...over,
});

test('fruity follows origin and process rules, not Brazil', () => {
  expect(isFruityCoffee(row())).toBe(true);
  expect(isFruityCoffee(row({ origin: 'Brazil', process: 'natural' }))).toBe(false);
  expect(isFruityCoffee(row({ origin: 'Colombia', process: 'natural' }))).toBe(true);
  expect(isFruityCoffee(row({ origin: 'Colombia', process: 'anaerobic' }))).toBe(true);
  expect(isFruityCoffee(row({ origin: 'Colombia', process: 'carbonic maceration' }))).toBe(true);
  expect(isFruityCoffee(row({ origin: 'Colombia', process: 'carbonic-maceration' }))).toBe(true);
  expect(isFruityCoffee(row({ origin: 'Colombia', process: 'washed' }))).toBe(false);
});

test('AI lists apply roast, freshness, set and uncertain-price rules', () => {
  const rows = [
    row({ url: 'kenya', name: 'Kenya AA', roaster: 'A', origin: 'Kenya', roast_type: 'filter' }),
    row({ url: 'ethiopia', name: 'Ethiopia Sidamo', roaster: 'B', origin: 'Ethiopia', roast_type: 'filter' }),
    row({ url: 'old', name: 'Old Kenya', roaster: 'C', origin: 'Kenya', roast_type: 'filter', last_seen: '2026-10-01' }),
    row({ url: 'set', name: 'Tasting Set', roaster: 'D', origin: 'Kenya', roast_type: 'filter' }),
    row({ url: 'missing-roast', name: 'Unknown Roast', roaster: 'E', origin: 'Kenya', roast_type: null }),
  ];
  const text = buildAiList(rows, 'filter-fruity', Date.parse('2027-01-01T00:00:00Z'));
  expect(text).toContain('Filter, fruity coffees');
  expect(text).toContain('Kenya AA');
  expect(text).toContain('Ethiopia Sidamo');
  expect(text).not.toContain('Old Kenya');
  expect(text).not.toContain('Tasting Set');
  expect(text).not.toContain('Unknown Roast');
});

test('AI lists choose one cheapest coffee per roaster and print every clean pack', () => {
  const rows = [
    row({ roaster: 'A', url: 'https://shop.sk/a1', name: 'A cheap', price: 8, weight_g: 250 }),
    row({ roaster: 'A', url: 'https://shop.sk/a2', name: 'A dear', price: 40, weight_g: 1000 }),
    row({ roaster: 'B', url: 'b', name: 'B coffee', price: 12, weight_g: 250 }),
  ];
  const text = buildAiList(rows, 'filter-fruity', Date.parse('2027-01-01T00:00:00Z'));
  expect(text).toContain('A cheap');
  expect(text).not.toContain('A dear');
  expect(text).toContain('250 g €8.00');
  expect(text).toContain('B coffee');
});

test('classic includes chocolate and nuts, blends and all other coffees', () => {
  const rows = [
    row({ roaster: 'A', url: 'blend', name: 'House Blend', origin: 'Blend', process: null, roast_type: 'espresso' }),
    row({ roaster: 'B', url: 'brazil', name: 'Brazil', origin: 'Brazil', process: 'natural', roast_type: 'espresso' }),
  ];
  const text = buildAiList(rows, 'espresso-classic', Date.parse('2027-01-01T00:00:00Z'));
  expect(text).toContain('House Blend');
  expect(text).toContain('Brazil');
  expect(text).toContain('not stated');
});
