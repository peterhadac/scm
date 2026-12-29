import { test, expect } from '@playwright/test';
import { buildMapData, CITY_COORDS, townSlug } from '@/lib/mapData';
import { catalogue, product, withFiles } from './files';

// The real roasters.yaml and other-roasters.yaml: a missing town leaves a roaster off the map.
test('every roaster’s town has coordinates', () => {
  const { markers, unmapped } = buildMapData({ all: true });
  expect(unmapped.map((r) => r.name)).toEqual([]);
  expect(markers.length).toBeGreaterThan(50);
});

test('every town is in Slovakia, in a place and with an anchor of its own', () => {
  const towns = Object.entries(CITY_COORDS);
  for (const [town, { lat, lng }] of towns) {
    expect(lat > 47.7 && lat < 49.7 && lng > 16.8 && lng < 22.6, `${town}: ${lat}, ${lng}`).toBe(true);
  }
  expect(new Set(towns.map(([, { lat, lng }]) => `${lat},${lng}`)).size).toBe(towns.length);
  expect(new Set(towns.map(([town]) => townSlug(town))).size).toBe(towns.length);
  expect(townSlug('Nové Mesto nad Váhom')).toBe('nove-mesto-nad-vahom');
});

test('roasters share their town’s dot, and one in an unknown town is reported, not lost', () => {
  const files = {
    ...catalogue([
      // One coffee in two packs, and one in both roasts.
      product({ url: '1', packaging: [{ weight_g: 250, price: 10 }, { weight_g: 1000, price: 30 }] }),
      product({ url: '2', roast_type: 'filter' }),
      product({ url: '2', roast_type: 'espresso' }),
    ]),
    'roasters.yaml': JSON.stringify({
      roasters: [
        // Listed out of order: the page lists towns by name.
        { slug: 'empty', name: 'Empty', url: 'https://empty.sk', metadata: { city: 'Žilina' } },
        { slug: 'goriffee', name: 'Goriffee', url: 'https://goriffee.sk', metadata: { city: 'Nitra' } },
        { slug: 'lost', name: 'Lost', url: 'https://lost.sk', metadata: { city: 'Atlantída' } },
      ],
    }),
    'other-roasters.yaml': JSON.stringify({
      roasters: [
        { name: 'Bean Up', city: 'Nitra', scrape_status: 'planned' },
        { name: 'Unrecorded', city: 'Nitra' },
      ],
    }),
  };
  const goriffee = { name: 'Goriffee', url: 'https://goriffee.sk', coffeeCount: 2 };
  const empty = { name: 'Empty', url: 'https://empty.sk', coffeeCount: 0 };
  const lost = { name: 'Lost', url: 'https://lost.sk', coffeeCount: 0 };
  const beanUp = { name: 'Bean Up', url: undefined, scrapeStatus: 'planned' };
  const unrecorded = { name: 'Unrecorded', url: undefined, scrapeStatus: 'unrecorded' };

  const all = withFiles(files, () => buildMapData({ all: true }));
  expect(all).toEqual({
    markers: [
      { city: 'Nitra', ...CITY_COORDS.Nitra, roasters: [beanUp, goriffee, unrecorded] },
      { city: 'Žilina', ...CITY_COORDS['Žilina'], roasters: [empty] },
    ],
    unmapped: [lost],
  });

  const tracked = withFiles(files, () => buildMapData());
  expect(tracked.markers.map((m) => m.roasters)).toEqual([[goriffee], [empty]]);
});

test('an unknown scrape status fails instead of showing a missing label', () => {
  const files = {
    ...catalogue([]),
    'roasters.yaml': JSON.stringify({ roasters: [] }),
    'other-roasters.yaml': JSON.stringify({
      roasters: [{ name: 'Invalid', city: 'Nitra', scrape_status: 'unknown-value' }],
    }),
  };
  expect(() => withFiles(files, () => buildMapData({ all: true }))).toThrow(
    'Unknown scrape_status in other-roasters.yaml: unknown-value',
  );
});
