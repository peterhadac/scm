// The coffee table's rules, without its UI: what one row is, which rows match
// the filters, their order, and when a price is too old to trust. Used by
// CoffeeTableIsland.tsx in the browser; tested in unit/coffeeTable.spec.ts.
import { fold } from './fold';
import type { Lang } from './i18n';

// One pack of one coffee.
export interface TableRowData {
  id: string;
  name: string;
  url: string;
  roaster: string;
  origin: string;
  originLabel: string | null;
  blendComposition: string;
  process: string;
  processLabel: string | null;
  processVariant: 'washed' | 'honey' | 'natural' | 'process';
  decaf: boolean;
  // "Pre-order", or null for a coffee on sale now.
  stockLabel: string | null;
  roast: string;
  roastLabel: string;
  variant: string;
  weight: number | null;
  price: number;
  per100g: number | null;
  lastSeen: string;
  // First price recorded, and the sparkline if it has moved since.
  history: { first: number; since: string; points: string | null } | null;
  // Same price listed for several weights: a probable scrape error. The
  // row still shows, flagged, and sorts with the rows lacking a value.
  priceUnclear: boolean;
  best: boolean;
}

// The packs as sent to the browser: field names once, then only values. Astro
// would repeat all 21 names for each of 1500 packs, over half of the page.
export const packRows = (rows: TableRowData[]) =>
  JSON.stringify([Object.keys(rows[0] ?? {}), ...rows.map((r) => Object.values(r))]);

export function unpackRows(packed: string): TableRowData[] {
  const [keys, ...rows] = JSON.parse(packed) as [string[], ...unknown[][]];
  return rows.map((values) => Object.fromEntries(keys.map((key, i) => [key, values[i]])) as unknown as TableRowData);
}

// One table row: a coffee, shown at its cheapest pack per 100 g.
export interface CoffeeGroup extends TableRowData {
  options: TableRowData[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
// Over a week of missed daily scrapes: the page-level data is overdue.
const DATA_STALE_AFTER_DAYS = 8;
// Three weeks without confirming one product: its roaster's own scrape has
// been failing (issue #28), so this price may no longer hold.
const ROW_STALE_AFTER_DAYS = 21;

export const daysSince = (iso: string, now: number) => {
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(t) ? 0 : (now - t) / DAY_MS;
};

export const isDataStale = (lastUpdated: string, now: number) =>
  Boolean(lastUpdated) && daysSince(lastUpdated, now) > DATA_STALE_AFTER_DAYS;

// When the whole table is overdue the alert above it says so once; the
// clock then only marks rows that are older than the last update.
export const isRowStale = (r: TableRowData, lastUpdated: string, now: number) =>
  Boolean(r.lastSeen) &&
  daysSince(r.lastSeen, now) > ROW_STALE_AFTER_DAYS &&
  (!isDataStale(lastUpdated, now) || r.lastSeen < lastUpdated);

export type SortKey = 'name' | 'roaster' | 'origin' | 'process' | 'weight' | 'price' | 'per100g';
export type FilterKey = 'roaster' | 'origin' | 'process' | 'roast';
export type Filters = Record<FilterKey, string[]>;

export const NO_FILTERS: Filters = { roaster: [], origin: [], process: [], roast: [] };

// What the address can hold: ?roaster=Goriffee&origin=Kenya&origin=Peru&q=geisha&max=6
export interface UrlView {
  query: string;
  filters: Filters;
  limit: number | null;
}
const FILTER_KEYS = Object.keys(NO_FILTERS) as FilterKey[];

// A value no coffee on this page has is dropped: an old link shows too much
// rather than an empty table.
export function viewFromSearch(search: string, rows: TableRowData[]): UrlView {
  const params = new URLSearchParams(search);
  const max = Number(params.get('max'));
  return {
    query: params.get('q') ?? '',
    filters: Object.fromEntries(
      FILTER_KEYS.map((key) => {
        const values = new Set(rows.map((r) => r[key]));
        return [key, [...new Set(params.getAll(key))].filter((v) => v && values.has(v))];
      }),
    ) as Filters,
    limit: max > 0 && Number.isFinite(max) ? max : null,
  };
}

// `search` with this view in it. Other parameters stay as they are.
export function searchFromView({ query, filters, limit }: UrlView, search = ''): string {
  const params = new URLSearchParams(search);
  for (const key of ['q', 'max', ...FILTER_KEYS]) params.delete(key);
  if (query.trim()) params.set('q', query.trim());
  for (const key of FILTER_KEYS) for (const value of filters[key]) params.append(key, value);
  if (limit !== null) params.set('max', String(limit));
  return params.size ? `?${params}` : '';
}

// Nothing chosen means anything goes.
const allows = (chosen: string[], value: string) => chosen.length === 0 || chosen.includes(value);

// null = the cell shows "—". Such rows stay at the bottom in either sort
// direction, so flipping a sort never surfaces a screenful of dashes first.
function sortValue(row: TableRowData, key: SortKey): number | string | null {
  switch (key) {
    case 'name':
      return row.name.toLowerCase();
    case 'roaster':
      return row.roaster.toLowerCase();
    // Sort by the displayed (localized) label, not the English key: on /sk
    // the column reads Slovak labels.
    case 'origin':
      return row.originLabel?.toLowerCase() ?? null;
    case 'process':
      return row.processLabel?.toLowerCase() ?? null;
    case 'weight':
      return row.weight;
    case 'price':
      return row.price;
    case 'per100g':
      return row.priceUnclear ? null : row.per100g;
  }
}

export const trustedPer100g = (r: TableRowData) => (r.priceUnclear ? null : r.per100g) ?? Infinity;

// One row per coffee: its product page is what identifies it.
export function groupByCoffee(packs: TableRowData[]): CoffeeGroup[] {
  const byUrl = new Map<string, TableRowData[]>();
  for (const p of packs) byUrl.set(p.url, [...(byUrl.get(p.url) ?? []), p]);
  return [...byUrl].map(([url, group]) => ({
    ...group.reduce((best, p) => (trustedPer100g(p) < trustedPer100g(best) ? p : best)),
    // The coffee's own id: filters can change which pack leads the row.
    id: url,
    roastLabel: [...new Set(group.map((p) => p.roastLabel).filter(Boolean))].join(' / '),
    options: group.sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0) || a.price - b.price),
  }));
}

export function uniqueOptions(rows: TableRowData[], key: 'roaster' | 'origin' | 'process', lang: Lang) {
  const seen = new Map<string, string>();
  for (const r of rows) {
    const value = r[key];
    if (!value || seen.has(value)) continue;
    const label = key === 'origin' ? r.originLabel : key === 'process' ? r.processLabel : r.roaster;
    seen.set(value, label ?? value);
  }
  return [...seen].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, lang));
}

// The table's rows: the coffees with a pack that matches, in order.
export function visibleCoffees(
  rows: TableRowData[],
  { query, filters, limit, sort }: {
    query: string;
    filters: Filters;
    // The most to pay per 100 g; null = no limit.
    limit: number | null;
    sort: { key: SortKey; dir: 'asc' | 'desc' };
  },
  lang: Lang,
): CoffeeGroup[] {
  const q = fold(query.trim());
  const matched = rows.filter(
    (r) =>
      (!q || fold(`${r.name} ${r.roaster}`).includes(q)) &&
      allows(filters.roaster, r.roaster) &&
      allows(filters.origin, r.origin) &&
      allows(filters.process, r.process) &&
      allows(filters.roast, r.roast),
  );
  // The limit applies to the coffee's cheapest pack, so its options stay
  // complete. An unclear price can't be shown to be within the limit.
  const coffees = groupByCoffee(matched).filter((c) => limit === null || trustedPer100g(c) <= limit);
  const factor = sort.dir === 'asc' ? 1 : -1;
  return coffees.sort((a, b) => {
    const va = sortValue(a, sort.key);
    const vb = sortValue(b, sort.key);
    if (va === null && vb === null) return 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    const diff =
      typeof va === 'string' || typeof vb === 'string'
        ? String(va).localeCompare(String(vb), lang)
        : va - vb;
    return diff * factor;
  });
}
