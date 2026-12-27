import { test, expect } from '@playwright/test';
import { matchWords } from '@/lib/fold';
import type { SearchEntry, SearchIndex } from '@/lib/search';
import { catalogue, product, withFiles } from './files';

// search.ts reads import.meta.env, which this runner doesn't have, so Vite loads it as in the build.
let searchIndex: (lang: 'en' | 'sk') => SearchIndex;
test.beforeAll(async () => {
  const { runnerImport } = await import(require.resolve('vite', { paths: [require.resolve('astro/package.json')] }));
  ({ searchIndex } = (await runnerImport('./src/lib/search.ts', { base: '/scm/' })).module);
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
      'data/scrape_status.yaml': '{}',
      'other-roasters.yaml': JSON.stringify({ roasters: [{ name: 'Pražiareň Žaba', city: 'Nitra' }] }),
    },
    () => searchIndex(lang),
  );

// As SearchMenu.tsx matches them.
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
    { label: 'Bad link', hint: 'Goriffee', href: '/scm/roasters/goriffee/alert-1/' },
    { label: 'Keňa AA', hint: 'Goriffee', href: '/scm/roasters/goriffee/kena/' },
    { label: 'Žltý Bourbon', hint: 'Goriffee', href: '/scm/roasters/goriffee/zlty/' },
  ]);
});

test('countries and roasters lead to their page in the same language, other roasters to the map', () => {
  const links = (lang: 'en' | 'sk') => {
    const { origins, roasters } = index(lang);
    return [...origins, ...roasters].map((e) => [e.label, e.href]);
  };
  // A roaster with coffees opens them; the others open their town on the map.
  expect(links('en')).toEqual([
    ['Kenya', '/scm/origins/kenya/'],
    ['Brazil', '/scm/origins/brazil/'],
    ['Goriffee', '/scm/coffees/?roaster=Goriffee'],
    ['Pražiareň Žaba', '/scm/map/#nitra'],
  ]);
  expect(links('sk')).toEqual([
    ['Keňa', '/scm/sk/origins/kenya/'],
    ['Brazília', '/scm/sk/origins/brazil/'],
    ['Goriffee', '/scm/sk/coffees/?roaster=Goriffee'],
    ['Pražiareň Žaba', '/scm/sk/map/#nitra'],
  ]);
});
