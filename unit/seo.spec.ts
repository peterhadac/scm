import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { originJsonLd } from '@/lib/origins';
import { shareCard } from '@/lib/share';
import { catalogue, product, withFiles } from './files';

test('a page shows the share image of its kind, or the homepage’s', () => {
  expect(shareCard('/coffees/filter/', 'en').file).toBe('/share/coffees-en.png');
  expect(shareCard('/filter-recipe/', 'sk').file).toBe('/share/brew-methods-sk.png');
  for (const path of ['/', '/stats/', '/constructor/']) expect(shareCard(path, 'sk').file, path).toBe('/share/home-sk.png');
});

test('structured data leaves out a price that is probably a scrape error', () => {
  const unclear = product({
    url: 'https://shop.sk/unclear',
    packaging: [{ weight_g: 250, price: 34 }, { weight_g: 1000, price: 34 }],
  });
  const list = withFiles(catalogue([product(), unclear]), () => originJsonLd('Kenya'));
  expect(list.itemListElement.map(({ item }) => item.url)).toEqual(['https://shop.sk/kenya']);
  // It is still on the page, so it counts.
  expect(list.numberOfItems).toBe(2);
});

test('structured data lists the 20 cheapest coffees per 100 g and counts all', () => {
  // The dearest first; the last one is cheapest in its big pack.
  const coffees = Array.from({ length: 25 }, (_, i) => product({ url: `https://shop.sk/${i}`, packaging: [{ weight_g: 250, price: 40 - i }] }));
  coffees.push(product({ url: 'https://shop.sk/big', packaging: [{ weight_g: 250, price: 50 }, { weight_g: 1000, price: 55 }] }));
  const list = withFiles(catalogue(coffees), () => originJsonLd('Kenya'));
  expect(list.numberOfItems).toBe(26);
  expect(list.itemListElement).toHaveLength(20);
  expect(list.itemListElement.slice(0, 2).map(({ item }) => item.url)).toEqual(['https://shop.sk/big', 'https://shop.sk/24']);
  expect(list.itemListElement[0].item.offers).toMatchObject({ lowPrice: '50.00', highPrice: '55.00', offerCount: 2 });
});

// Build addresses come from `site` and `base` in astro.config.mjs, not page code.
test('no source file writes out the site’s address outside the fixed ChatGPT prompt links', () => {
  const files = fs.readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.(astro|tsx?|mdx|css)$/.test(f));
  const found = files.flatMap((file) =>
    fs
      .readFileSync(path.join('src', file), 'utf8')
      .split('\n')
      .filter(
        (line) =>
          !/^\s*(\/\/|\*|\/\*)/.test(line) &&
          /peterhadac\.github\.io|slovakcoffeemap\.info|(^|[\s'"`(])\/scm\b/.test(line),
      )
      .map((line) => `${file}: ${line.trim()}`),
  );
  const promptLinks = found.filter(
    (line) => line.startsWith('components/AiPicker.astro: ') && /https:\/\/slovakcoffeemap\.info\/ai\/(espresso|filter)-(fruity|classic)\.txt/.test(line),
  );
  const listPaths = ['espresso-fruity', 'espresso-classic', 'filter-fruity', 'filter-classic'];
  expect(promptLinks.map((line) => line.match(/https:\/\/slovakcoffeemap\.info(\/ai\/[^ ]+)/)?.[1]).sort()).toEqual(
    [...listPaths, ...listPaths].map((path) => `/ai/${path}.txt`).sort(),
  );
  expect(found.filter((line) => !promptLinks.includes(line)), 'build addresses from Astro config; do not hard-code the site domain or deployment path').toEqual([]);
});
