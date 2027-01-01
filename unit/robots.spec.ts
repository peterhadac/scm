import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { NAV, isNavGroup } from '@/lib/nav';

test('robots.txt forbids none of the addresses that llms.txt names', () => {
  // Read as text, because the unit tests can't load import.meta.
  const named = [...fs.readFileSync('src/pages/llms.txt.ts', 'utf8').matchAll(/url\('(.+?)'\)/g)].map((m) => m[1]);
  expect(named).toContain('/api/stats.json');
  expect(named).toEqual(expect.arrayContaining([
    '/ai/espresso-fruity.txt',
    '/ai/espresso-classic.txt',
    '/ai/filter-fruity.txt',
    '/ai/filter-classic.txt',
  ]));
  const paths = [...named, ...NAV.flatMap((entry) => (isNavGroup(entry) ? entry.items : [entry])).map((item) => item.href)];
  const forbidden = [...fs.readFileSync('public/robots.txt', 'utf8').matchAll(/^Disallow:[ \t]*(\S+)/gim)].map((m) => m[1]);
  expect(paths.filter((path) => forbidden.some((start) => path.startsWith(start)))).toEqual([]);
});
