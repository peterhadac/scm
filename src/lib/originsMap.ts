// Build-time choropleth data for the origins index (issue #87): world
// country outlines from world-atlas (110m resolution), projected with
// d3-geo in the frontmatter — the browser receives plain colored SVG
// paths, no client-side map library.
import { geoArea, geoContains, geoEquirectangular, geoMercator, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import type { FeatureCollection, Geometry, Position } from 'geojson';
import type { Topology } from 'topojson-specification';
import worldData from 'world-atlas/countries-110m.json';
import detailedWorld from 'world-atlas/countries-50m.json';
import { listOrigins, originSlug, type OriginSummary } from './origins';

// Origin keys that aren't a single geographic country — shown as a text
// note under the map, never as a filled shape.
const NON_GEOGRAPHIC = new Set(['Blend', 'Svet']);

// Origin key → world-atlas country name, for the cases where they differ:
// world-atlas abbreviates some names, and a few origins in current data
// are regions or spelling variants that still have one honest home
// country ("Blue Mountain" is definitionally Jamaica; Huila/Tolima are
// Colombian departments — their counts aggregate into Colombia's shade).
const ORIGIN_TO_COUNTRY: Record<string, string> = {
  'Democratic Republic of the Congo': 'Dem. Rep. Congo',
  'Dominican Republic': 'Dominican Rep.',
  'Blue Mountain': 'Jamaica',
  Huila: 'Colombia',
  Tolima: 'Colombia',
  Indonézie: 'Indonesia',
};

// Shade buckets by coffee count — class names map to CSS fills in the
// component. Fixed thresholds (not quantiles) so the same count always
// reads as the same shade week over week.
export function bucketFor(count: number): string {
  if (count >= 25) return 'oc-b4';
  if (count >= 10) return 'oc-b3';
  if (count >= 3) return 'oc-b2';
  if (count >= 1) return 'oc-b1';
  return 'oc-none';
}

export interface CountryShape {
  d: string;
  name: string; // world-atlas display name (map's own label, not localized)
  count: number;
  // Origin key to link/label with (the origin page slug source); null for
  // countries with no coffees.
  originKey: string | null;
  slug: string | null;
  bucket: string;
  center: [number, number];
  // Whether the count, drawn at the centre, stays on the country's own land.
  fitsCount: boolean;
  // Left and right edge, to tell which strips of the map it falls in.
  span: [number, number];
}

export interface ChoroplethData {
  shapes: CountryShape[];
  // Geographic origins that matched no atlas country — surfaced as a note
  // rather than silently dropped.
  unmatched: OriginSummary[];
  nonGeographic: OriginSummary[];
  // y of the Tropics of Cancer and Capricorn.
  tropics: number[];
  width: number;
  height: number;
}

const BELT = { west: -118, east: 156 };
const TROPIC = 23.44;

export function buildChoropleth(width = 1440, height = 360): ChoroplethData {
  const world = worldData as unknown as Topology;
  const countries = feature(
    world,
    world.objects.countries,
  ) as unknown as FeatureCollection<Geometry, { name: string }>;

  // Only the coffee belt: the crop runs a little past the tropics, and the
  // Pacific is left out. Hawaii, the one origin there, is named below the map.
  const { west, east } = BELT;
  const scale = width / (((east - west) * Math.PI) / 180);
  const projection = geoEquirectangular()
    .scale(scale)
    .translate([-((west * Math.PI) / 180) * scale, height / 2]);
  const path = geoPath(projection);
  const tropics = [TROPIC, -TROPIC].map((lat) => projection([0, lat])![1]);

  // Aggregate origin counts by atlas country name; the origin with the
  // highest count "owns" the link target (Colombia over Huila/Tolima).
  const byCountry = new Map<string, { count: number; origin: OriginSummary }>();
  const unmatched: OriginSummary[] = [];
  const nonGeographic: OriginSummary[] = [];
  const atlasNames = new Set(countries.features.map((f) => f.properties.name));

  for (const summary of listOrigins()) {
    if (NON_GEOGRAPHIC.has(summary.origin)) {
      nonGeographic.push(summary);
      continue;
    }
    const countryName = ORIGIN_TO_COUNTRY[summary.origin] ?? summary.origin;
    if (!atlasNames.has(countryName)) {
      unmatched.push(summary);
      continue;
    }
    const existing = byCountry.get(countryName);
    if (existing) {
      existing.count += summary.coffeeCount;
      if (summary.coffeeCount > existing.origin.coffeeCount) existing.origin = summary;
    } else {
      byCountry.set(countryName, { count: summary.coffeeCount, origin: summary });
    }
  }

  const shapes: CountryShape[] = [];
  for (const f of countries.features) {
    const d = path(f);
    if (!d) continue;
    const entry = byCountry.get(f.properties.name);
    const center = path.centroid(f);
    // About half the size of the digits, set at 26px.
    const half = [String(entry?.count ?? 0).length * 5, 9];
    shapes.push({
      d,
      name: f.properties.name,
      count: entry?.count ?? 0,
      originKey: entry?.origin.origin ?? null,
      slug: entry ? originSlug(entry.origin.origin) : null,
      bucket: bucketFor(entry?.count ?? 0),
      center,
      fitsCount: [[-1, -1], [1, -1], [-1, 1], [1, 1]].every(([x, y]) =>
        geoContains(f, projection.invert!([center[0] + x * half[0], center[1] + y * half[1]])!),
      ),
      span: [path.bounds(f)[0][0], path.bounds(f)[1][0]],
    });
  }
  // Colored countries last → painted on top, so their strokes aren't
  // overdrawn by empty neighbours.
  shapes.sort((a, b) => a.count - b.count);

  return { shapes, unmatched, nonGeographic, tropics, width, height };
}

// One origin country's outline as an SVG path fitted to width x height, or
// null for origins that aren't a country.
export function countryOutline(origin: string, width: number, height: number): string | null {
  const world = detailedWorld as unknown as Topology;
  const countries = feature(world, world.objects.countries) as unknown as FeatureCollection<Geometry, { name: string }>;
  const country = countries.features.find((f) => f.properties.name === (ORIGIN_TO_COUNTRY[origin] ?? origin));
  if (!country) return null;
  // Far-off specks (Cocos Island, say) would shrink the country to a corner.
  if (country.geometry.type === 'MultiPolygon') {
    const area = (coordinates: Position[][]) => geoArea({ type: 'Polygon', coordinates });
    const largest = Math.max(...country.geometry.coordinates.map(area));
    country.geometry.coordinates = country.geometry.coordinates.filter((c) => area(c) > largest / 100);
  }
  return geoPath(geoMercator().fitSize([width, height], country))(country);
}
