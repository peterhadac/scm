// What the header search finds besides the site's own pages. Served as a
// static JSON file per language, loaded only when someone opens the search.
import { roasterCoffeesHref } from './roasterHref';
import { flattenProducts, safeUrl } from './coffees';
import { BREWING_WORDS, localizedOrigin, UI, type Lang } from './i18n';
import { buildMapData, townSlug } from './mapData';
import { listOrigins } from './origins';

export interface SearchEntry {
  label: string;
  hint: string;
  href: string;
  // More to find it by, not shown: the BREWING_WORDS of a coffee's roasts.
  brewing?: string;
}
export type SearchIndex = Record<'origins' | 'roasters' | 'coffees', SearchEntry[]>;

export function searchIndex(lang: Lang): SearchIndex {
  const root = `${import.meta.env.BASE_URL.replace(/\/$/, '')}${lang === 'sk' ? '/sk' : ''}`;
  const count = UI[lang].coffeeCount;
  const coffees = new Map<string, SearchEntry>();
  for (const r of flattenProducts()) {
    const coffee = coffees.get(r.url) ?? { label: r.name, hint: r.roaster, href: safeUrl(r.url) };
    const words = BREWING_WORDS[r.roast_type ?? ''];
    // A coffee sold in both roasts has the words of both, once.
    if (words && !coffee.brewing?.includes(words)) coffee.brewing = [coffee.brewing, words].filter(Boolean).join(' ');
    coffees.set(r.url, coffee);
  }
  return {
    origins: listOrigins().map((o) => ({
      label: localizedOrigin(o.origin, lang) ?? o.origin,
      hint: count(o.coffeeCount),
      href: `${root}/origins/${o.slug}/`,
    })),
    roasters: buildMapData({ all: true }).markers.flatMap((m) =>
      m.roasters.map((r) => ({ label: r.name, hint: m.city, href: r.coffeeCount ? roasterCoffeesHref(r.name, lang) : `${root}/map/#${townSlug(m.city)}` })),
    ),
    coffees: [...coffees.values()].sort((a, b) => a.label.localeCompare(b.label, lang)),
  };
}
