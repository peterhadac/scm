// What the header search finds besides the site's own pages. Served as a
// static JSON file per language, loaded only when someone opens the search.
import { listCoffees, listRoasters } from './coffeePages';
import { localizedOrigin, UI, type Lang } from './i18n';
import { buildMapData, townSlug } from './mapData';
import { listOrigins } from './origins';

export interface SearchEntry {
  label: string;
  hint: string;
  href: string;
}
export type SearchIndex = Record<'origins' | 'roasters' | 'coffees', SearchEntry[]>;

export function searchIndex(lang: Lang): SearchIndex {
  const root = `${import.meta.env.BASE_URL.replace(/\/$/, '')}${lang === 'sk' ? '/sk' : ''}`;
  const count = UI[lang].coffeeCount;
  // Roasters we don't follow have no page, only their town on the map.
  const pages = new Map(listRoasters().map((r) => [r.name, `${root}${r.path}`]));
  return {
    origins: listOrigins().map((o) => ({
      label: localizedOrigin(o.origin, lang) ?? o.origin,
      hint: count(o.coffeeCount),
      href: `${root}/origins/${o.slug}/`,
    })),
    roasters: buildMapData({ all: true }).markers.flatMap((m) =>
      m.roasters.map((r) => ({ label: r.name, hint: m.city, href: pages.get(r.name) ?? `${root}/map/#${townSlug(m.city)}` })),
    ),
    coffees: listCoffees()
      .filter((c) => !c.soldOut)
      .map(({ main, path }) => ({ label: main.name, hint: main.roaster, href: `${root}${path}` }))
      .sort((a, b) => a.label.localeCompare(b.label, lang)),
  };
}
