import * as React from 'react';
import type { Geometry, Position } from 'geojson';
import { cva } from 'class-variance-authority';
import { Map, MapControls, MapMarker, useMap } from '@/components/ui/map';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { UI, type Lang } from '@/lib/i18n';
import type { CityMarker } from '@/lib/mapData';
import { spread } from '@/lib/spread';
import { TextLink } from './TextLink';

interface Props {
  lang: Lang;
  country: Geometry;
  towns: CityMarker[];
}

const LABELS = {
  en: {
    loading: 'Loading map…',
    error: 'The map can’t be shown here. The list below has every town.',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    other: 'Not tracked',
    locale: {
      'Map.Title': 'Map of roasters',
      'AttributionControl.ToggleAttribution': 'Map credits',
      'CooperativeGesturesHandler.WindowsHelpText': 'Use Ctrl + scroll to zoom the map',
      'CooperativeGesturesHandler.MacHelpText': 'Use ⌘ + scroll to zoom the map',
      'CooperativeGesturesHandler.MobileHelpText': 'Use two fingers to move the map',
    },
  },
  sk: {
    loading: 'Načítava sa mapa…',
    error: 'Mapu tu nevieme zobraziť. Všetky mestá nájdete v zozname nižšie.',
    zoomIn: 'Priblížiť',
    zoomOut: 'Oddialiť',
    other: 'Nesledujeme',
    locale: {
      'Map.Title': 'Mapa pražiarní',
      'AttributionControl.ToggleAttribution': 'Zdroje mapy',
      'CooperativeGesturesHandler.WindowsHelpText': 'Mapu priblížite klávesom Ctrl a kolieskom',
      'CooperativeGesturesHandler.MacHelpText': 'Mapu priblížite klávesom ⌘ a posúvaním',
      'CooperativeGesturesHandler.MobileHelpText': 'Mapu posúvajte dvoma prstami',
    },
  },
};

// Fixed colours: a yellow dot with Spruce text reads the same on both maps.
export const townDot = cva(
  'inline-flex items-center justify-center rounded-full border-2 border-spruce font-display leading-none font-bold text-spruce tabular-nums',
  { variants: { tracked: { true: 'bg-signpost', false: 'bg-white' } } },
);

const isTracked = (r: { coffeeCount?: number }) => r.coffeeCount !== undefined;

function CountryOutline({ country }: { country: Geometry }) {
  const { map, isLoaded } = useMap();
  // Runs again after a theme switch, which drops every layer.
  React.useEffect(() => {
    if (!isLoaded) return;
    const color = getComputedStyle(document.documentElement).getPropertyValue('--foreground').trim();
    map.addSource('country', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: country } });
    map.addLayer({ id: 'country-fill', type: 'fill', source: 'country', paint: { 'fill-color': color, 'fill-opacity': 0.08 } });
    map.addLayer({ id: 'country-line', type: 'line', source: 'country', paint: { 'line-color': color, 'line-width': 2 } });
  }, [map, isLoaded, country]);
  return null;
}

function Towns({ towns, lang }: Pick<Props, 'towns' | 'lang'>) {
  const { map } = useMap();
  const [layout, setLayout] = React.useState<{ size: number; offset: [number, number] }[]>([]);

  // Seen from afar the towns around Bratislava would cover each other, so
  // dots are nudged apart; zooming in brings each back to its own place.
  React.useEffect(() => {
    function place() {
      // The whole country on a phone leaves room for small dots only; one
      // zoom step makes them big enough to tap.
      const small = map.getZoom() < 6;
      const sizes = towns.map((t) => (small ? 14 : 20) + Math.sqrt(t.roasters.length) * (small ? 3 : 5));
      const offsets = spread(towns.map((t, i) => ({ ...map.project([t.lng, t.lat]), r: sizes[i] / 2 + 0.5 })));
      setLayout(sizes.map((size, i) => ({ size, offset: offsets[i] })));
    }
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    place();
    map.on('zoomend', place);
    map.on('resize', place);
    return () => {
      map.off('zoomend', place);
      map.off('resize', place);
    };
  }, [map, towns]);

  return layout.map(({ size, offset }, i) => {
    const { city, lat, lng, roasters } = towns[i];
    return (
      <MapMarker key={city} longitude={lng} latitude={lat} offset={offset}>
        <Popover>
          <PopoverTrigger
            data-town={city}
            aria-label={`${city}: ${UI[lang].roasterCount(roasters.length)}`}
            title={city}
            className={townDot({
              tracked: roasters.some(isTracked),
              class: 't-hover cursor-pointer outline-none hover:border-white focus-visible:ring-4 focus-visible:ring-ring',
            })}
            style={{ width: size, height: size, fontSize: Math.max(size * 0.6, 12) }}
          >
            {roasters.length}
          </PopoverTrigger>
          <PopoverContent aria-label={city} collisionPadding={16} className="max-h-72 overflow-y-auto">
            <PopoverTitle className="font-display text-2xl leading-none font-bold">{city}</PopoverTitle>
            <ul className="m-0 mt-2 list-none p-0 text-sm">
              {roasters.map((r) => (
                <li key={r.name} className="flex items-baseline justify-between gap-4 border-t py-2">
                  {r.url ? <TextLink href={r.url}>{r.name}</TextLink> : r.name}
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {r.coffeeCount === undefined ? LABELS[lang].other : UI[lang].coffeeCount(r.coffeeCount)}
                  </span>
                </li>
              ))}
            </ul>
          </PopoverContent>
        </Popover>
      </MapMarker>
    );
  });
}

export function RoasterMapIsland({ lang, country, towns }: Props) {
  const t = LABELS[lang];
  const points = (country as { coordinates: unknown[] }).coordinates.flat(country.type === 'MultiPolygon' ? 2 : 1) as Position[];
  const lngs = points.map((p) => p[0]);
  const lats = points.map((p) => p[1]);
  return (
    <Map
      className="size-full"
      loadingLabel={t.loading}
      errorLabel={t.error}
      // The whole country on any screen, phones included.
      bounds={[Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)]}
      fitBoundsOptions={{ padding: 24 }}
      // One finger or the wheel keeps scrolling the page.
      cooperativeGestures
      dragRotate={false}
      maxPitch={0}
      locale={t.locale}
    >
      <CountryOutline country={country} />
      <MapControls zoomInLabel={t.zoomIn} zoomOutLabel={t.zoomOut} />
      <Towns towns={towns} lang={lang} />
    </Map>
  );
}
