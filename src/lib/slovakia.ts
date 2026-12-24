// Build-time outline of Slovakia (world-atlas, 10m resolution), projected
// with d3-geo like the origins map: the browser receives plain SVG paths.
import { geoMercator, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import type { Topology } from 'topojson-specification';
import worldData from 'world-atlas/countries-10m.json';

export function slovakiaFeature(): Feature<Geometry, { name: string }> {
  const world = worldData as unknown as Topology;
  const countries = feature(world, world.objects.countries) as unknown as FeatureCollection<Geometry, { name: string }>;
  const slovakia = countries.features.find((f) => f.properties.name === 'Slovakia');
  if (!slovakia) throw new Error('world-atlas has no country named "Slovakia"');
  return slovakia;
}

export function projectSlovakia(width: number, height: number, margin: number) {
  const country = slovakiaFeature();
  const projection = geoMercator().fitExtent(
    [
      [margin, margin],
      [width - margin, height - margin],
    ],
    country,
  );
  return {
    outline: geoPath(projection)(country) ?? '',
    project: (lng: number, lat: number) => projection([lng, lat]) as [number, number],
  };
}
