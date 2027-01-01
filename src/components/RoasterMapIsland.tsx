import * as React from 'react';
import type { Geometry, Position } from 'geojson';
import { cva } from 'class-variance-authority';
import { Map, MapControls, MapMarker, useMap } from '@/components/ui/map';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { UI, type Lang } from '@/lib/i18n';
import type { CityMarker } from '@/lib/mapData';
import { darkMapPaint } from '@/lib/mapPaint';
import { gather, spread } from '@/lib/spread';
import { RoasterName } from './RoasterName';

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
    group: (city: string, roasters: string) => `${city} and nearby: ${roasters}, zoom in`,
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
    group: (city: string, roasters: string) => `${city} a okolie: ${roasters}, priblížiť`,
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
  {
    variants: {
      tracked: { true: 'bg-signpost', false: 'bg-white' },
      // Several towns in one dot.
      group: { true: 'border-4 border-double' },
    },
  },
);

// Below this zoom the whole country is phone-sized and full-size dots don't
// fit, so towns this many pixels apart share one.
const GROUP_BELOW_ZOOM = 6;
const GROUP_WITHIN = 32;

const DOT = 't-hover cursor-pointer outline-none hover:border-white focus-visible:ring-4 focus-visible:ring-ring';

const isTracked = (r: { coffeeCount?: number }) => r.coffeeCount !== undefined;

function CountryOutline({ country }: { country: Geometry }) {
  const { map, isLoaded } = useMap();
  // Runs again after a theme switch, which drops every layer.
  React.useEffect(() => {
    if (!isLoaded) return;
    const theme = getComputedStyle(document.documentElement);
    const role = (name: string) => theme.getPropertyValue(name).trim();
    const color = role('--foreground');
    if (theme.colorScheme === 'dark') {
      for (const layer of map.getStyle().layers) {
        for (const [property, value] of darkMapPaint(layer, role)) {
          const [, name, to] = [layer.id, property, value] as Parameters<typeof map.setPaintProperty>;
          map.setPaintProperty(layer.id, name, to);
        }
      }
    }
    map.addSource('country', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: country } });
    map.addLayer({ id: 'country-fill', type: 'fill', source: 'country', paint: { 'fill-color': color, 'fill-opacity': 0.08 } });
    map.addLayer({ id: 'country-line', type: 'line', source: 'country', paint: { 'line-color': color, 'line-width': 2 } });
  }, [map, isLoaded, country]);
  return null;
}

interface Dot {
  // The biggest first; more than one only in a group.
  towns: CityMarker[];
  size: number;
  offset: [number, number];
}

function Towns({ towns, lang }: Pick<Props, 'towns' | 'lang'>) {
  const { map } = useMap();
  const [dots, setDots] = React.useState<Dot[]>([]);
  // The town to focus once a group pressed from the keyboard has opened.
  const focusNext = React.useRef<string | null>(null);

  // Seen from afar the towns around Bratislava would cover each other, so
  // dots are nudged apart, and grouped where even that isn't enough; zooming
  // in brings each back to its own place.
  React.useEffect(() => {
    function place() {
      const points = towns.map((t) => ({ ...map.project([t.lng, t.lat]), weight: t.roasters.length }));
      const groups = map.getZoom() < GROUP_BELOW_ZOOM ? gather(points, GROUP_WITHIN) : towns.map((_, i) => [i]);
      const sizes = groups.map((g) => 20 + Math.sqrt(g.reduce((sum, i) => sum + points[i].weight, 0)) * 5);
      const offsets = spread(groups.map(([i], g) => ({ x: points[i].x, y: points[i].y, r: sizes[g] / 2 + 0.5 })));
      setDots(groups.map((g, i) => ({ towns: g.map((t) => towns[t]), size: sizes[i], offset: offsets[i] })));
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

  React.useEffect(() => {
    if (!focusNext.current) return;
    map.getContainer().querySelector<HTMLElement>(`[data-town="${focusNext.current}"]`)?.focus();
    focusNext.current = null;
  }, [map, dots]);

  function open(group: CityMarker[], fromKeyboard: boolean) {
    if (fromKeyboard) focusNext.current = group[0].city;
    const lngs = group.map((t) => t.lng);
    const lats = group.map((t) => t.lat);
    map.fitBounds([Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)], { padding: 64, maxZoom: 10 });
  }

  return dots.map(({ towns: group, size, offset }) => {
    const [{ city, lat, lng, roasters }] = group;
    const all = group.flatMap((t) => t.roasters);
    const style = { width: size, height: size, fontSize: size * 0.6 };
    return (
      // New markers go last on the map, so when groups open or close all are
      // made again: the tab order stays west to east.
      <MapMarker key={`${dots.length} ${city}`} longitude={lng} latitude={lat} offset={offset}>
        {group.length > 1 ? (
          <button
            type="button"
            data-group={group.length}
            aria-label={LABELS[lang].group(city, UI[lang].roasterCount(all.length))}
            className={townDot({ tracked: all.some(isTracked), group: true, class: DOT })}
            style={style}
            onClick={(e) => open(group, e.detail === 0)}
          >
            {all.length}
          </button>
        ) : (
          <Popover>
            <PopoverTrigger
              data-town={city}
              aria-label={`${city}: ${UI[lang].roasterCount(roasters.length)}`}
              title={city}
              className={townDot({ tracked: roasters.some(isTracked), class: DOT })}
              style={style}
            >
              {roasters.length}
            </PopoverTrigger>
            <PopoverContent aria-label={city} collisionPadding={16} className="max-h-72 overflow-y-auto">
              <PopoverTitle className="font-display text-2xl leading-none font-bold">{city}</PopoverTitle>
              <ul className="m-0 mt-2 list-none p-0 text-sm">
                {roasters.map((r) => (
                  <li key={r.name} className="flex items-baseline justify-between gap-4 border-t py-2">
                    <span>
                      <RoasterName lang={lang} roaster={r} />
                    </span>
                    <span className="text-right text-muted-foreground tabular-nums">
                      {r.coffeeCount === undefined
                        ? UI[lang].roasterScrapeStatus(r.scrapeStatus ?? 'unrecorded')
                        : UI[lang].coffeeCount(r.coffeeCount)}
                    </span>
                  </li>
                ))}
              </ul>
            </PopoverContent>
          </Popover>
        )}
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
      // The 34-roaster dot is about 49 px across; keep its radius clear of
      // the country bounds padding so it cannot clip at a viewport edge.
      fitBoundsOptions={{ padding: 48 }}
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
