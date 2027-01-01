import { expect, test } from '@playwright/test';
import { buildDigestFeed } from '@/lib/digestFeed';
import type { Digest } from '@/lib/digest';
import { withFiles } from './files';

const site = new URL('https://slovakcoffeemap.info');

function week(key: string, year: number, week: number, from: string, to: string, digest: Partial<Digest> = {}) {
  return JSON.stringify({
    key,
    year,
    week,
    from,
    to,
    hasHistory: true,
    isBaseline: false,
    hasNewRoasters: false,
    newCoffees: [],
    drops: [],
    rises: [],
    ...digest,
  });
}

function feed(files: Record<string, string>, lang: 'en' | 'sk', now: string): string {
  return withFiles(files, () =>
    buildDigestFeed(lang, new Date(`${now}T00:00:00Z`), site),
  );
}

test('a finished week has one item and a running week has none', () => {
  const saved = week('2026-53', 2026, 53, '2026-12-28', '2027-01-03', {
    drops: [{
      row: { name: 'Kenya AA', roaster: 'Goriffee', price: 10, weight_g: 250, url: 'https://shop.sk/kenya', roast_type: 'filter' },
      prevPrice: 12,
      date: '2026-12-31',
    }],
  });
  const xml = feed({ 'data/weeks/2026-53.json': saved }, 'en', '2027-01-04');
  expect(xml.match(/<item>/g)).toHaveLength(1);
  expect(xml).toContain('<guid isPermaLink="false">week-2026-53</guid>');
  expect(xml).toContain('<pubDate>Mon, 04 Jan 2027 00:00:00 GMT</pubDate>');
  expect(xml).toContain('https://slovakcoffeemap.info/week/2026-53/');
  expect(feed({}, 'en', '2027-01-04')).not.toContain('<item>');
});

test('three saved weeks have distinct items in both languages', () => {
  const files = {
    'data/weeks/2026-53.json': week('2026-53', 2026, 53, '2026-12-28', '2027-01-03'),
    'data/weeks/2027-1.json': week('2027-1', 2027, 1, '2027-01-04', '2027-01-10'),
    'data/weeks/2027-2.json': week('2027-2', 2027, 2, '2027-01-11', '2027-01-17'),
  };
  for (const lang of ['en', 'sk'] as const) {
    const xml = feed(files, lang, '2027-01-18');
    expect(xml.match(/<item>/g)).toHaveLength(3);
    expect([...xml.matchAll(/<guid isPermaLink="false">(.*?)<\/guid>/g)].map((match) => match[1])).toEqual([
      'week-2027-2',
      'week-2027-1',
      'week-2026-53',
    ]);
    expect(xml).toContain(lang === 'en' ? 'Week 53/2026' : 'Týždeň 53/2026');
  }
});

test('the feed contains only the newest ten saved weeks', () => {
  const files: Record<string, string> = {};
  for (let i = 0; i < 12; i++) {
    const n = i + 1;
    const key = `2027-${n}`;
    files[`data/weeks/${key}.json`] = week(key, 2027, n, `2027-01-${String(n).padStart(2, '0')}`, `2027-01-${String(n).padStart(2, '0')}`);
  }
  const xml = feed(files, 'en', '2027-06-01');
  const guids = [...xml.matchAll(/<guid isPermaLink="false">(.*?)<\/guid>/g)].map((match) => match[1]);
  expect(guids).toHaveLength(10);
  expect(guids[0]).toBe('week-2027-12');
  expect(guids.at(-1)).toBe('week-2027-3');
});
