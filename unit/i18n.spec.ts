import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { load } from 'js-yaml';
import { ROAST_NOT_STATED } from '@/lib/coffees';
import {
  formatEur,
  localizedOrigin,
  localizedProcess,
  localizedRoastType,
  ORIGIN_LABELS,
  PROCESS_LABELS,
  ROAST_TYPE_LABELS,
  UI,
} from '@/lib/i18n';

const yaml = (file: string) => load(fs.readFileSync(file, 'utf8')) as any;
const okProduct = yaml('data/products.schema.yaml').definitions.ok_product.properties;

// The contract with the scraper: a value it may write has a label in both
// languages. Without one the English key shows up on the Slovak page.
for (const [field, values, labels] of [
  ['roast_type', okProduct.roast_type.enum.map((v: string | null) => v ?? ROAST_NOT_STATED), ROAST_TYPE_LABELS],
  ['process', okProduct.process.enum.filter(Boolean), PROCESS_LABELS],
  ['origin', [...Object.keys(yaml('data/coffee_origins.yaml')), 'Blend'], ORIGIN_LABELS],
] as const) {
  test(`every ${field} has a label in both languages`, () => {
    expect(values.length).toBeGreaterThan(0);
    expect(values.filter((v: string) => !labels[v]?.en || !labels[v]?.sk)).toEqual([]);
  });
}

test('both languages have the same interface texts', () => {
  expect(Object.keys(UI.sk).sort()).toEqual(Object.keys(UI.en).sort());
});

test('labels fall back to the stored value, and to nothing without one', () => {
  expect(localizedOrigin('Kenya', 'sk')).toBe('Keňa');
  expect(localizedOrigin('Atlantis', 'sk')).toBe('Atlantis');
  expect(localizedProcess(null, 'sk')).toBeNull();
  expect(localizedRoastType('', 'sk')).toBeNull();
});

test('Slovak counts follow the noun, and prices each language', () => {
  expect([1, 2, 4, 5, 0].map(UI.sk.coffeeCount)).toEqual(['1 káva', '2 kávy', '4 kávy', '5 káv', '0 káv']);
  expect([1, 2].map(UI.en.coffeeCount)).toEqual(['1 coffee', '2 coffees']);
  expect(formatEur(3, 'en')).toBe('€3.00');
  expect(formatEur(3, 'sk')).toBe('3,00\u00a0€');
});
