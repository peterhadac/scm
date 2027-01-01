import { test, expect } from '@playwright/test';
import { matchWords } from '@/lib/fold';
import { BREWING_WORDS } from '@/lib/i18n';
import { suggest } from '@/lib/suggest';
import type { SearchEntry, SearchIndex } from '@/lib/search';
import { catalogue, product, withFiles } from './files';

// search.ts reads import.meta.env, which this runner doesn't have, so Vite loads it as in the build.
let searchIndex: (lang: 'en' | 'sk') => SearchIndex;
test.beforeAll(async () => {
  const { runnerImport } = await import(require.resolve('vite', { paths: [require.resolve('astro/package.json')] }));
  ({ searchIndex } = (await runnerImport('./src/lib/search.ts', { base: '/' })).module);
});

const index = (lang: 'en' | 'sk') =>
  withFiles(
    {
      ...catalogue([
        product({ name: 'Žltý Bourbon', url: 'https://shop.sk/zlty', origin: 'Brazil', packaging: [{ weight_g: 250, price: 10 }, { weight_g: 1000, price: 30 }] }),
        product({ name: 'Keňa AA', url: 'https://shop.sk/kena', roast_type: 'filter' }),
        product({ name: 'Keňa AA', url: 'https://shop.sk/kena', roast_type: 'espresso' }),
        product({ name: 'Bad link', url: 'javascript:alert(1)' }),
        product({ name: 'Sold out', url: 'https://shop.sk/gone', stock_status: 'out-of-stock' }),
        product({ name: 'Held back', url: 'https://shop.sk/held', status: 'incomplete' }),
      ]),
      'roasters.yaml': JSON.stringify({ roasters: [{ slug: 'goriffee', name: 'Goriffee', metadata: { city: 'Liptovský Mikuláš' } }] }),
      'other-roasters.yaml': JSON.stringify({ roasters: [{ name: 'Pražiareň Žaba', city: 'Nitra' }] }),
    },
    () => searchIndex(lang),
  );

// As suggest() matches them.
const find = (entries: SearchEntry[], typed: string) =>
  entries.filter((e) => matchWords('', typed, [e.label, e.hint])).map((e) => e.label);

test('finds a coffee, roaster or country with and without diacritics', () => {
  const { coffees, roasters, origins } = index('sk');
  for (const typed of ['žltý', 'zlty', 'ZLTY BOURBON', 'bourbon goriffee']) expect(find(coffees, typed), typed).toEqual(['Žltý Bourbon']);
  for (const typed of ['keňa', 'kena']) {
    expect(find(coffees, typed), typed).toEqual(['Keňa AA']);
    expect(find(origins, typed), typed).toEqual(['Keňa']);
  }
  for (const typed of ['pražiareň žaba', 'praziaren zaba', 'nitra']) expect(find(roasters, typed), typed).toEqual(['Pražiareň Žaba']);
  expect(find(coffees, 'kolumbia')).toEqual([]);
});

test('lists each coffee on sale once, in order, and never links to a script', () => {
  expect(index('en').coffees).toEqual([
    { label: 'Bad link', hint: 'Goriffee', href: '#', brewing: BREWING_WORDS.filter },
    { label: 'Keňa AA', hint: 'Goriffee', href: 'https://shop.sk/kena', brewing: `${BREWING_WORDS.filter} ${BREWING_WORDS.espresso}` },
    { label: 'Žltý Bourbon', hint: 'Goriffee', href: 'https://shop.sk/zlty', brewing: BREWING_WORDS.filter },
  ]);
});

test('countries and roasters lead to their page in the same language', () => {
  const links = (lang: 'en' | 'sk') => {
    const { origins, roasters } = index(lang);
    return [...origins, ...roasters].map((e) => [e.label, e.href]);
  };
  // A roaster with coffees opens them; the others open their town on the map.
  expect(links('en')).toEqual([
    ['Kenya', '/origins/kenya/'],
    ['Brazil', '/origins/brazil/'],
    ['Goriffee', '/coffees/?roaster=Goriffee'],
    ['Pražiareň Žaba', '/map/#nitra'],
  ]);
  expect(links('sk')).toEqual([
    ['Keňa', '/sk/origins/kenya/'],
    ['Brazília', '/sk/origins/brazil/'],
    ['Goriffee', '/sk/coffees/?roaster=Goriffee'],
    ['Pražiareň Žaba', '/sk/map/#nitra'],
  ]);
});

test('suggests a few of each kind, pages first, and nothing for an empty search', () => {
  const many = (label: string) => Array.from({ length: 20 }, (_, i) => ({ label: `${label} ${i}`, hint: '', href: '#' }));
  const entries = { pages: many('Káva page'), origins: many('Other'), roasters: many('Kava'), coffees: many('kává') };
  expect(suggest(entries, 'kava').map((g) => [g.kind, g.entries.length])).toEqual([['pages', 3], ['roasters', 3], ['coffees', 8]]);
  expect(suggest({ pages: entries.pages }, 'page 19').flatMap((g) => g.entries.map((e) => e.label))).toEqual(['Káva page 19']);
  expect(suggest(entries, '  ')).toEqual([]);
});

test('suggests one coffee per roaster before a second one from any of them', () => {
  const coffees = Array.from({ length: 20 }, (_, i) => ({ label: `Kenya ${i}`, hint: i < 12 ? 'A' : i < 16 ? 'B' : 'C', href: '#' }));
  const [group] = suggest({ coffees }, 'kenya');
  expect(group.entries.map((e) => e.label)).toEqual([0, 12, 16, 1, 2, 3, 4, 5].map((i) => `Kenya ${i}`));
});

test('suggests coffees by how they are brewed, those with the word in their name first', () => {
  const coffee = (label: string, hint: string, brewing?: string) => ({ label, hint, href: '#', brewing });
  const entries = {
    pages: [{ label: 'V60', hint: '', href: '/brew-methods/v60/' }],
    roasters: [{ label: 'Moka Coffeeshop', hint: 'Nitra', href: '/map/#nitra' }],
    coffees: [
      coffee('Brazil', 'A', BREWING_WORDS.espresso),
      coffee('Kenya', 'A', BREWING_WORDS.filter),
      coffee('Mystery', 'A'),
      coffee('Peru', 'B', BREWING_WORDS.espresso),
      coffee('Moka Blend', 'B'),
    ],
  };
  const found = (query: string) => suggest(entries, query).map((g) => [g.kind, ...g.entries.map((e) => e.label)]);
  expect(found('v60')).toEqual([['pages', 'V60'], ['coffees', 'Kenya']]);
  expect(found('moka')).toEqual([['roasters', 'Moka Coffeeshop'], ['coffees', 'Moka Blend', 'Brazil', 'Peru']]);
  expect(found('kavovar peru')).toEqual([['coffees', 'Peru']]);
  // Part of "prekvapkávač" and "kávovar", but not what they mean.
  for (const query of ['káva', 'kávova']) expect(found(query), query).toEqual([]);
});
