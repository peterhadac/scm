import { expect, test } from '@playwright/test';
import { noResultEvent } from '@/lib/track';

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
