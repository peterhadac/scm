import { test, expect } from '@playwright/test';
import { fold, matchWords } from '@/lib/fold';
import { langFromPath, localePath } from '@/lib/lang';
import { breadcrumbs } from '@/lib/nav';
import { originSlug } from '@/lib/origins';

test('langFromPath reads the language from the path below the base', () => {
  for (const path of ['/scm/sk', '/scm/sk/', '/scm/sk/coffees/']) expect(langFromPath(path, '/scm'), path).toBe('sk');
  for (const path of ['/scm', '/scm/', '/scm/coffees/', '/scm/skuska/']) expect(langFromPath(path, '/scm'), path).toBe('en');
  expect(langFromPath('/sk/coffees/', '')).toBe('sk');
});

test('localePath gives the same page in the other language', () => {
  for (const [en, sk] of [['/', '/sk/'], ['/coffees/', '/sk/coffees/'], ['/skuska/', '/sk/skuska/']]) {
    expect(localePath(en, 'sk')).toBe(sk);
    expect(localePath(sk, 'en')).toBe(en);
    expect(localePath(en, 'en')).toBe(en);
    expect(localePath(sk, 'sk')).toBe(sk);
  }
  expect(localePath('/sk', 'en')).toBe('/');
});

test('breadcrumbs follow the menu, and end in the title of a page it does not list', () => {
  expect(breadcrumbs('/map/', 'sk', 'x')).toEqual([{ label: 'Mapa pražiarní' }]);
  expect(breadcrumbs('/coffees/', 'en', 'x')).toEqual([{ label: 'Roasted coffee', href: '/coffees/' }]);
  expect(breadcrumbs('/coffees/filter/', 'en', 'x')).toEqual([
    { label: 'Roasted coffee', href: '/coffees/' },
    { label: 'Filter coffees' },
  ]);
  expect(breadcrumbs('/origins/kenya/', 'sk', 'Keňa')).toEqual([
    { label: 'Pražená káva', href: '/coffees/' },
    { label: 'Podľa pôvodu', href: '/origins/' },
    { label: 'Keňa' },
  ]);
  expect(breadcrumbs('/knowledge/water/', 'sk', 'x')).toEqual([{ label: 'Všetko o káve', href: '/knowledge/' }, { label: 'Voda' }]);
  expect(breadcrumbs('/filter-recipe/', 'sk', 'x')).toEqual([{ label: 'Spôsoby prípravy', href: '/brew-methods/' }, { label: 'Nájsť recept na V60' }]);
  expect(breadcrumbs('/drinks/filterccino/', 'sk', 'x')).toEqual([{ label: 'Nápoje', href: '/drinks/' }, { label: 'Filterccino' }]);
  expect(breadcrumbs('/stats/', 'en', 'Stats')).toEqual([{ label: 'Stats' }]);
});

test('originSlug makes a plain path segment', () => {
  expect(originSlug('Papua New Guinea')).toBe('papua-new-guinea');
  expect(originSlug('Timor-Leste')).toBe('timor-leste');
});

test('search ignores diacritics and case, and wants every word', () => {
  expect(fold('Žltá KÁVA Pražiareň')).toBe('zlta kava praziaren');
  expect(matchWords('', 'keňa gori', ['Kena AA', 'Goriffee'])).toBe(1);
  expect(matchWords('', 'kena brazil', ['Keňa AA', 'Goriffee'])).toBe(0);
});
