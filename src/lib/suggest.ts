import { matchWords } from './fold';
import type { SearchEntry, SearchIndex } from './search';

export type SuggestionKind = 'pages' | keyof SearchIndex;

// How many of each kind the header search suggests: enough coffees to choose
// from, and few enough of the rest that the coffees stay in view.
const LIMITS: Record<SuggestionKind, number> = { pages: 3, origins: 3, roasters: 3, coffees: 8 };

// One coffee per roaster first, or a roaster whose names start with a digit takes every place.
function mixRoasters(coffees: SearchEntry[]) {
  const seen = new Set<string>();
  const first = coffees.filter((c) => !seen.has(c.hint) && seen.add(c.hint));
  return [...first, ...coffees.filter((c) => !first.includes(c))];
}

export function suggest(entries: Partial<Record<SuggestionKind, SearchEntry[]>>, query: string) {
  if (!query.trim()) return [];
  return (Object.keys(LIMITS) as SuggestionKind[]).flatMap((kind) => {
    const all = entries[kind] ?? [];
    const named = all.filter((e) => matchWords('', query, [e.label, e.hint]));
    // Names first: "moka" means every espresso coffee, but one called Moka even more.
    const found = [...named, ...all.filter((e) => e.brewing && !named.includes(e) && matchWords('', query, [e.label, e.hint], e.brewing))];
    const ordered = kind === 'coffees' ? mixRoasters(found) : found;
    return found.length ? [{ kind, entries: ordered.slice(0, LIMITS[kind]) }] : [];
  });
}
