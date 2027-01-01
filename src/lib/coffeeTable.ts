// The coffee table's rules, without its UI: what one row is, which rows match
// the filters, their order, and when a price is too old to trust. Used by
// CoffeeTableIsland.tsx in the browser; tested in unit/coffeeTable.spec.ts.
import { fold, hasWords } from './fold';
import { BREWING_WORDS, localizedOrigin, localizedProcess, localizedRoastType, localizedStockStatus, PACK_SIZE_LABELS, SEARCH_WORDS, type Lang } from './i18n';

// One pack of one coffee, as the page sends it.
export interface PackData {
  name: string;
  url: string;
  roaster: string;
  origin: string;
  blendComposition: string;
  process: string;
  decaf: boolean;
  // 'pre-order', or null for a coffee on sale now.
  stock: string | null;
  roast: string;
  variant: string;
  weight: number | null;
  price: number;
  lastSeen: string;
  // The day of the first price recorded.
  since: string | null;
  // That price and the sparkline, if the price has moved since.
  moved: { first: number; points: string } | null;
  // Same price listed for several weights: a probable scrape error. The
  // row still shows, flagged, and sorts with the rows lacking a value.
  priceUnclear: boolean;
  best: boolean;
  // Several coffees or packs sold together, by isSet() and isMultipack().
  set: boolean;
}

// What the browser adds to it.
export interface TableRowData extends PackData {
  id: string;
  originLabel: string | null;
  processLabel: string | null;
  processVariant: 'washed' | 'honey' | 'natural' | 'process';
  // "Pre-order", or null for a coffee on sale now.
  stockLabel: string | null;
  roastLabel: string;
  per100g: number | null;
  // Which choice of the Pack filter it is, a key of PACK_SIZE_LABELS; '' without a weight.
  size: string;
  // Everything the search looks in, folded once: it runs over every pack on each key press.
  searchText: string;
  // The BREWING_WORDS of its roast, folded; the search takes them only whole.
  brewing: string;
}

export const pricePer100g = (price: number, weight: number | null) => (weight ? (price / weight) * 100 : null);

const packSize = (weight: number | null) =>
  !weight ? '' : weight <= 250 ? '250' : weight <= 500 ? '500' : weight <= 1000 ? '1000' : 'over-1000';

// Shops may list the same pack once per grind or roast level. Those with the same
// weight, roast and displayed text become one option at the lowest price.
export function mergeSamePacks(rows: PackData[]): PackData[] {
  const merged = new Map<string, PackData>();
  for (const row of rows) {
    const key = JSON.stringify([row.url, row.weight, row.roast, row.variant]);
    const same = merged.get(key);
    merged.set(key, same ? (row.price < same.price ? row : same) : row);
  }
  return [...merged.values()];
}

// The packs as sent to the browser, one list per field: value, how many packs
// in a row have it, next value, and so on. A coffee's packs follow each other
// and share most fields, so this is a fifth of the size of a list per pack.
export function packRows(rows: PackData[]): string {
  const keys = Object.keys(rows[0] ?? {}) as (keyof PackData)[];
  return JSON.stringify(
    Object.fromEntries(
      keys.map((key) => {
        const runs: unknown[] = [];
        rows.forEach((row, i) => {
          if (i > 0 && row[key] === rows[i - 1][key]) (runs[runs.length - 1] as number)++;
          else runs.push(row[key], 1);
        });
        return [key, runs];
      }),
    ),
  );
}

export function unpackRows(packed: string, lang: Lang): TableRowData[] {
  const rows: Record<string, unknown>[] = [];
  for (const [key, runs] of Object.entries(JSON.parse(packed) as Record<string, unknown[]>)) {
    let row = 0;
    for (let i = 0; i < runs.length; i += 2) {
      for (let n = runs[i + 1] as number; n > 0; n--) (rows[row++] ??= {})[key] = runs[i];
    }
  }
  return (rows as unknown as PackData[]).map((r, i) => {
    const originLabel = localizedOrigin(r.origin, lang);
    const processLabel = localizedProcess(r.process, lang);
    const roastLabel = localizedRoastType(r.roast, lang) ?? '';
    return {
      ...r,
      id: String(i),
      originLabel,
      processLabel,
      processVariant: r.process === 'washed' || r.process === 'natural' || r.process === 'honey' ? r.process : 'process',
      stockLabel: localizedStockStatus(r.stock, lang),
      roastLabel,
      per100g: pricePer100g(r.price, r.weight),
      size: packSize(r.weight),
      searchText: fold(
        [
          r.name, r.roaster, originLabel, r.origin, processLabel, r.process, SEARCH_WORDS[r.process],
          // "Roast not stated" is no roast to search for.
          ...(r.roast === 'not-stated' ? [] : [roastLabel, r.roast]),
          r.decaf && SEARCH_WORDS.decaf,
        ].filter(Boolean).join(' '),
      ),
      brewing: fold(BREWING_WORDS[r.roast] ?? ''),
    };
  });
}

// One table row: a coffee, shown at its cheapest pack per 100 g.
export interface CoffeeGroup extends TableRowData {
  options: TableRowData[];
  // In the list with one coffee per roaster: how many more of this roaster's coffees match.
  more: number;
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

// Where the price ruler ends: the next €5 above all but the dearest 1% (at least
// one), so a few rarities don't squeeze every other coffee into its first inch.
export function rulerEnd(cheapestFirst: number[]): number {
  const n = cheapestFirst.length;
  const last = cheapestFirst[Math.max(0, n - 1 - Math.ceil(n / 100))] ?? 0;
  return Math.max(5, Math.ceil(last / 5) * 5);
}

// How many prices fall in each €0.50 of the price ruler; the last bin takes
// everything dearer.
export function priceBins(prices: number[], max: number): number[] {
  const bins = new Array<number>(max * 2).fill(0);
  for (const p of prices) bins[Math.min(Math.floor(p * 2), bins.length - 1)]++;
  return bins;
}

export type SortKey = 'name' | 'roaster' | 'origin' | 'process' | 'weight' | 'price' | 'per100g';
export type FilterKey = 'size' | 'roaster' | 'origin' | 'process' | 'roast';
export type Filters = Record<FilterKey, string[]>;

export const NO_FILTERS: Filters = { size: [], roaster: [], origin: [], process: [], roast: [] };

// What the address can hold: ?roaster=Goriffee&origin=Kenya&origin=Peru&q=geisha&min=3&max=6&show=all
export interface UrlView {
  query: string;
  filters: Filters;
  // The least and the most to pay per 100 g; null = no limit.
  floor: number | null;
  limit: number | null;
  // Every coffee, not only the cheapest of each roaster.
  all: boolean;
}
const FILTER_KEYS = Object.keys(NO_FILTERS) as FilterKey[];
export const VIEW_PARAMS = ['q', 'min', 'max', 'show', ...FILTER_KEYS];

// A value no coffee on this page has is dropped: an old link shows too much
// rather than an empty table.
export function viewFromSearch(search: string, rows: TableRowData[]): UrlView {
  const params = new URLSearchParams(search);
  const price = (name: string) => {
    const value = Number(params.get(name));
    return value > 0 && Number.isFinite(value) ? value : null;
  };
  // Given the wrong way round, the two still mean the same range.
  const [floor, limit] = [price('min'), price('max')];
  const swap = floor !== null && limit !== null && floor > limit;
  return {
    query: params.get('q') ?? '',
    filters: Object.fromEntries(
      FILTER_KEYS.map((key) => {
        const values = new Set(rows.map((r) => r[key]));
        return [key, [...new Set(params.getAll(key))].filter((v) => v && values.has(v))];
      }),
    ) as Filters,
    floor: swap ? limit : floor,
    limit: swap ? floor : limit,
    all: params.get('show') === 'all',
  };
}

// `search` with this view in it. Other parameters stay as they are.
export function searchFromView({ query, filters, floor, limit, all }: UrlView, search = ''): string {
  const params = new URLSearchParams(search);
  for (const key of VIEW_PARAMS) params.delete(key);
  if (query.trim()) params.set('q', query.trim());
  for (const key of FILTER_KEYS) for (const value of filters[key]) params.append(key, value);
  if (floor !== null) params.set('min', String(floor));
  if (limit !== null) params.set('max', String(limit));
  if (all) params.set('show', 'all');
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
    more: 0,
  }));
}

// A capsule's or drip bag's price per 100 g isn't comparable with a bag of beans.
export const isBagRoast = (roast: string | null) => roast !== 'nespresso' && roast !== 'drip-bag';

// The price ruler's prices for some of the page's packs, as CoffeeTable.astro
// makes them for all: one per coffee, cheapest first, no unclear ones, and
// capsules and drip bags only on their own pages (`roastLocked`).
export function rulerPrices(packs: TableRowData[], roastLocked: boolean): number[] {
  return groupByCoffee(packs.filter((p) => roastLocked || isBagRoast(p.roast)))
    .map(trustedPer100g)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
}

// The pack sizes this page has, smallest first.
export function sizeOptions(rows: TableRowData[], lang: Lang) {
  const sizes = new Set(rows.map((r) => r.size));
  return Object.entries(PACK_SIZE_LABELS).filter(([value]) => sizes.has(value)).map(([value, label]) => ({ value, label: label[lang] }));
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

// The first item of each kind: of coffees sorted by price, the cheapest of each roaster.
export const firstPer = <T>(items: T[], key: (item: T) => string) => {
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(key(item)) && seen.add(key(item)));
};

// The cheapest coffee of each roaster. A set or an unclear price stands for its roaster only when it has nothing else here.
function onePerRoaster(coffees: CoffeeGroup[]): CoffeeGroup[] {
  const count = new Map<string, number>();
  for (const c of coffees) count.set(c.roaster, (count.get(c.roaster) ?? 0) + 1);
  const lastResort = (c: CoffeeGroup) => Number(c.set || trustedPer100g(c) === Infinity);
  // Two unclear prices differ by NaN: they keep their order.
  const cheapestFirst = [...coffees].sort((a, b) => lastResort(a) - lastResort(b) || trustedPer100g(a) - trustedPer100g(b) || 0);
  return firstPer(cheapestFirst, (c) => c.roaster).map((c) => ({ ...c, more: count.get(c.roaster)! - 1 }));
}

// Who asks for a roaster or types a text wants all that matches, not one coffee per roaster.
export const asksForAll = ({ query, filters }: Pick<UrlView, 'query' | 'filters'>) => filters.roaster.length > 0 || query.trim() !== '';

// The table's rows: the coffees with a pack that matches, or the cheapest of each roaster, in order.
export function visibleCoffees(
  rows: TableRowData[],
  { query, filters, floor, limit, all, sort }: UrlView & {
    sort: { key: SortKey; dir: 'asc' | 'desc' };
  },
  lang: Lang,
): CoffeeGroup[] {
  const words = fold(query.trim()).split(/\s+/);
  const matched = rows.filter(
    (r) =>
      hasWords(words, r.searchText, r.brewing) &&
      allows(filters.size, r.size) &&
      allows(filters.roaster, r.roaster) &&
      allows(filters.origin, r.origin) &&
      allows(filters.process, r.process) &&
      allows(filters.roast, r.roast),
  );
  // The limits apply to the coffee's cheapest pack, so its options stay
  // complete. An unclear price (Infinity) can't be shown to be within them.
  const within = (price: number) => price >= (floor ?? 0) && price <= (limit ?? Number.MAX_VALUE);
  const matching = groupByCoffee(matched).filter((c) => (floor === null && limit === null) || within(trustedPer100g(c)));
  const coffees = all || asksForAll({ query, filters }) ? matching : onePerRoaster(matching);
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

// Packs that match text and every filter, before the price limits are applied.
export function matchingPacks(
  rows: TableRowData[],
  { query, filters }: Pick<UrlView, 'query' | 'filters'>,
): TableRowData[] {
  const words = fold(query.trim()).split(/\s+/);
  return rows.filter(
    (r) =>
      hasWords(words, r.searchText, r.brewing) &&
      allows(filters.size, r.size) &&
      allows(filters.roaster, r.roaster) &&
      allows(filters.origin, r.origin) &&
      allows(filters.process, r.process) &&
      allows(filters.roast, r.roast),
  );
}

// One URL-count for the table, result line and phone sheet.
export function countMatchingCoffees(
  rows: TableRowData[],
  view: UrlView & { sort: { key: SortKey; dir: 'asc' | 'desc' } },
  lang: Lang,
): number {
  return visibleCoffees(rows, { ...view, all: true }, lang).length;
}
