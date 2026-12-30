import type { LayerSpecification } from 'maplibre-gl';

// OpenFreeMap's dark style is neutral grey, which looks foreign on our spruce
// pages. These rules repaint it with the site's own colour roles.

type Role = '--background' | '--card' | '--muted' | '--border' | '--muted-foreground';
type Paint = [property: string, value: unknown];

/** The paint one layer of the dark style gets; `color` reads a role from tailwind.css. */
export function darkMapPaint(layer: LayerSpecification, color: (role: Role) => string): Paint[] {
  const { id, type } = layer;
  const source = 'source-layer' in layer ? layer['source-layer'] : undefined;

  if (type === 'background') return [['background-color', color('--background')]];

  if (type === 'fill') {
    // Piers are part of the ground.
    const role = source === 'transportation' ? '--background' : source === 'water' ? '--muted' : '--card';
    const paint: Paint[] = [['fill-color', color(role)]];
    if (source === 'building') paint.push(['fill-outline-color', color('--border')]);
    return paint;
  }

  if (type === 'line') {
    // From afar a motorway is a single line; closer up its casing draws it.
    if (id === 'highway_motorway_inner') {
      return [['line-color', ['interpolate', ['linear'], ['zoom'], 5.8, color('--border'), 6, color('--background')]]];
    }
    if (/casing$|^boundary/.test(id)) return [['line-color', color('--border')]];
    if (/inner$|dashline$|pier$/.test(id)) return [['line-color', color('--background')]];
    return [['line-color', color('--muted')]];
  }

  // Place and road names: readable, but quieter than the town dots.
  if (type === 'symbol') return [['text-color', color('--muted-foreground')], ['text-halo-color', color('--background')]];

  return [];
}
