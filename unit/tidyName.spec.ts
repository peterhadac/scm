import { test, expect } from '@playwright/test';
import { tidyName } from '@/lib/tidyName';

test('shouted words are calmed, codes and mixed case stay', () => {
  for (const [shop, shown] of [
    ['Káva KOLUMBIA', 'Káva Kolumbia'],
    ['ČIERNOBIELA Espresso zmes 70/30', 'Čiernobiela Espresso zmes 70/30'],
    ['MEXICO SHG EP ESMERALDA', 'Mexico SHG EP Esmeralda'],
    ['Keňa AA Top', 'Keňa AA Top'],
    ['EL SALVADOR SL28 V60', 'El Salvador SL28 V60'],
    ['TATRAkáva Červená', 'TATRAkáva Červená'],
    ['Colombia IAPAR 59', 'Colombia IAPAR 59'],
  ]) expect(tidyName(shop)).toBe(shown);
});
