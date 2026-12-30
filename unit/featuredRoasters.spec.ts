import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { featuredRoasters } from '@/lib/featuredRoasters';
import { catalogue, withFiles } from './files';

test('every roaster on the homepage has its logo file', () => {
  const featured = featuredRoasters();
  expect(featured.length).toBeGreaterThan(0);
  for (const { logo } of featured) expect(fs.existsSync(`public/logos/${logo}.webp`), logo).toBe(true);
});

test('a roaster we don’t scrape is never on the homepage', () => {
  const files = {
    ...catalogue([]),
    'roasters.yaml': JSON.stringify({
      roasters: [{ slug: 'goriffee', name: 'Goriffee', url: 'https://goriffee.sk', metadata: { city: 'Nitra' } }],
    }),
    'other-roasters.yaml': JSON.stringify({ roasters: [{ name: 'Coffeein', city: 'Nitra' }] }),
  };
  expect(withFiles(files, () => featuredRoasters()).map((r) => r.name)).toEqual(['Goriffee']);
});
