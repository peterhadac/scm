import { matchWords } from './fold';
import type { SearchEntry, SearchIndex } from './search';

export type SuggestionKind = 'pages' | keyof SearchIndex;

// How many of each kind the header search suggests: enough coffees to choose
// from, and few enough of the rest that the coffees stay in view.
const LIMITS: Record<SuggestionKind, number> = { pages: 3, origins: 3, roasters: 3, coffees: 8 };

export function suggest(entries: Partial<Record<SuggestionKind, SearchEntry[]>>, query: string) {
  if (!query.trim()) return [];
  return (Object.keys(LIMITS) as SuggestionKind[]).flatMap((kind) => {
    const found = (entries[kind] ?? []).filter((e) => matchWords('', query, [e.label, e.hint])).slice(0, LIMITS[kind]);
    return found.length ? [{ kind, entries: found }] : [];
  });
}
