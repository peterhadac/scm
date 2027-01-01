import { expect, test } from '@playwright/test';
import { buildDigestFeed } from '@/lib/digestFeed';
import { finishedWeeks } from '@/lib/digest';
import { catalogue, product, withFiles } from './files';

const site = new URL('https://slovakcoffeemap.info');
const header = 'date,roaster,url,weight_g,price,name,variant,roast_type,correction';

function feed(rows: string[], lang: 'en' | 'sk', now: string): string {
  return withFiles(
    {
      ...catalogue([product({ url: 'coffee', name: 'Kenya AA' })]),
      'data/price_history.csv': [header, ...rows].join('\n'),
    },
    () => buildDigestFeed(lang, new Date(`${now}T00:00:00Z`), site),
  );
}

test('the first finished week appears on Monday but not while it is running', () => {
  const rows = [
    '2026-12-20,goriffee,coffee,250,12,Kenya AA,,filter,',
    '2026-12-31,goriffee,coffee,250,10,Kenya AA,,filter,',
  ];
  const monday = feed(rows, 'en', '2027-01-04');
  const friday = feed(rows, 'en', '2027-01-01');
  expect(monday.match(/<item>/g)).toHaveLength(1);
  expect(monday).toContain('<guid isPermaLink="false">week-2026-53</guid>');
  expect(monday).toContain('<pubDate>Mon, 04 Jan 2027 00:00:00 GMT</pubDate>');
  expect(monday).toContain('<description>Biggest drop: Kenya AA (Goriffee), €12.00 → €10.00</description>');
  expect(monday).toContain('https://slovakcoffeemap.info/week/2026-53/');
  expect(feed(rows, 'sk', '2027-01-04')).toContain('Najväčšia zľava: Kenya AA (Goriffee), 12,00\u00a0€ → 10,00\u00a0€');
  expect(friday).not.toContain('<item>');
});

test('three finished weeks have one distinct item each in both languages', () => {
  const rows = [
    '2026-12-20,goriffee,coffee,250,12,Kenya AA,,filter,',
    '2026-12-31,goriffee,coffee,250,10,Kenya AA,,filter,',
    '2027-01-06,goriffee,coffee,250,9,Kenya AA,,filter,',
    '2027-01-12,goriffee,coffee,250,8,Kenya AA,,filter,',
  ];
  for (const lang of ['en', 'sk'] as const) {
    const xml = feed(rows, lang, '2027-01-18');
    expect(xml.match(/<item>/g)).toHaveLength(3);
    expect([...xml.matchAll(/<guid isPermaLink="false">(.*?)<\/guid>/g)].map((match) => match[1])).toEqual([
      'week-2027-2',
      'week-2027-1',
      'week-2026-53',
    ]);
    expect(xml).toContain(lang === 'en' ? 'Week 53/2026' : 'Týždeň 53/2026');
    expect(xml).toContain(lang === 'en' ? '/week/2027-2/' : '/sk/week/2027-2/');
    expect(xml).toContain(`<language>${lang}</language>`);
  }
});

test('Slovak feed uses the site count forms in its weekly titles', () => {
  const rows = [
    ...Array.from({ length: 6 }, (_, index) =>
      `2026-12-20,goriffee,old-${index},250,12,Old Coffee ${index},,filter,`,
    ),
    '2026-12-30,goriffee,new-1,250,12,New Coffee One,,filter,',
    '2026-12-30,goriffee,new-2,250,12,New Coffee Two,,filter,',
  ];
  const xml = feed(rows, 'sk', '2027-01-04');
  expect(xml).toContain('Týždeň 53/2026: 2 nové kávy');
});

test('a finished week without recorded changes still has a localized item', () => {
  const english = feed([], 'en', '2027-01-04');
  const slovak = feed([], 'sk', '2027-01-04');
  expect(english).toContain('Week 53/2026: no changes');
  expect(slovak).toContain('Týždeň 53/2026: bez zmien');
  expect(english).not.toMatch(/<item>[\s\S]*?<description>/);
  expect(slovak).not.toMatch(/<item>[\s\S]*?<description>/);
});

test('the feed contains only the newest ten finished weeks', () => {
  const now = '2027-06-01';
  const weeks = finishedWeeks(new Date(`${now}T00:00:00Z`));
  const xml = feed([], 'en', now);
  const guids = [...xml.matchAll(/<guid isPermaLink="false">(.*?)<\/guid>/g)].map((match) => match[1]);
  expect(guids).toHaveLength(10);
  expect(guids[0]).toBe(`week-${weeks.at(-1)!.key}`);
  expect(guids.at(-1)).toBe(`week-${weeks.at(-10)!.key}`);
});
