import { test, expect } from '@playwright/test';
import { darkMapPaint } from '@/lib/mapPaint';

type Layer = Parameters<typeof darkMapPaint>[0];
const paint = (id: string, type: string, sourceLayer?: string) =>
  Object.fromEntries(darkMapPaint({ id, type, 'source-layer': sourceLayer } as Layer, (role) => role));

test('the dark map takes the site’s colours', () => {
  expect(paint('background', 'background')).toEqual({ 'background-color': '--background' });
  expect(paint('water', 'fill', 'water')).toEqual({ 'fill-color': '--muted' });
  expect(paint('landcover_wood', 'fill', 'landcover')).toEqual({ 'fill-color': '--card' });
  expect(paint('building', 'fill', 'building')).toEqual({ 'fill-color': '--card', 'fill-outline-color': '--border' });
  expect(paint('place_city', 'symbol', 'place')).toEqual({ 'text-color': '--muted-foreground', 'text-halo-color': '--background' });
});

test('a road stays an outline around the ground', () => {
  expect(paint('highway_major_casing', 'line', 'transportation')).toEqual({ 'line-color': '--border' });
  expect(paint('highway_major_inner', 'line', 'transportation')).toEqual({ 'line-color': '--background' });
  expect(paint('highway_minor', 'line', 'transportation')).toEqual({ 'line-color': '--muted' });
  // Seen from afar a motorway has no casing, so its own line must show.
  expect(paint('highway_motorway_inner', 'line', 'transportation')['line-color']).toContain('--border');
});

test('a layer of another type keeps its own paint', () => {
  expect(paint('relief', 'raster')).toEqual({});
});
