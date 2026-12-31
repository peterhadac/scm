import { expect, test } from '@playwright/test';
import { cleanHit, noResultEvent } from '@/lib/track';

test('a search that found nothing becomes an event name', () => {
  expect(noResultEvent('  Žltá KÁVA 250 ')).toBe('no-result: žltá káva 250');
  expect(noResultEvent('250 g')).toBe('no-result: 250 g');
  expect(noResultEvent('arabica 80 20')).toBe('no-result: arabica 80 20');
  expect(noResultEvent('arabica 80, 20')).toBe('no-result: arabica 80, 20');
  expect(noResultEvent('12345')).toBe('no-result: 12345');
  expect(noResultEvent('a'.repeat(50))).toBe(`no-result: ${'a'.repeat(40)}`);
});

test('an empty or possibly personal text is not counted', () => {
  // The last one is personal only past the 40 characters we would send.
  for (const typed of ['', '  ', 'jana@example.sk', '0905123456', '0905 123 456', '+421 905 123 456', '+421 (0)905/123-456', '0905.123.456', '0905\u2011123\u2011456', 'order 123456', `${'a'.repeat(45)}@example.sk`]) {
    expect(noResultEvent(typed), typed).toBeNull();
  }
});

test('a hit holds no typed text or filter, but keeps campaigns and other sites', () => {
  const site = 'https://slovakcoffeemap.info';
  const clean = (hit: { p?: string; r?: string; q?: string }) => cleanHit({ p: '/coffees/', r: '', q: '', ...hit }, site);
  expect(clean({ q: '?q=jana%40example.sk' }).q).toBe('');
  expect(clean({ q: '?roaster=Goriffee&origin=Kenya&min=3&max=6' }).q).toBe('');
  expect(clean({ q: '?utm_campaign=june&q=jana&utm_source=ig&ref=forum' }).q).toBe('?utm_campaign=june&utm_source=ig&ref=forum');
  expect(clean({ r: `${site}/coffees/?q=jana%40example.sk` }).r).toBe(`${site}/coffees/`);
  for (const r of ['https://www.google.com/search?q=coffee', `${site}.example.com/?q=coffee`, 'scm coffees table', '']) {
    expect(clean({ r }).r).toBe(r);
  }
  // The 404 page, and the name of an event.
  expect(clean({ p: '/missing/?q=jana%40example.sk' }).p).toBe('/missing/');
  expect(clean({ p: 'no-result: what?' }).p).toBe('no-result: what?');
});
