// Weekly digest data (issue #55): what changed on the Slovak coffee market
// over the last WINDOW_DAYS days, derived entirely at build time from
// data/price_history.csv (issue #41) + the current products.yaml rows.
// The scrape runs daily, so the window is a rolling one ending at the build
// date rather than "the latest run". "New" means the coffee's first ever
// observation falls inside the window, at a roaster read before it and not just read again; a price change compares today's
// price with the one that applied when the window opened.
import { flattenProducts, roasterNames, variantLabel, type CoffeeRow } from './coffees';
import { isRoastType, loadPriceHistory, seriesFor, type PricePoint } from './priceHistory';
import { tidyName } from './tidyName';

const WINDOW_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_ARCHIVE_MONDAY = '2026-12-28';

export interface FinishedWeek {
  key: string;
  year: number;
  week: number;
  from: string;
  to: string;
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function mondayOfIsoWeek(date: Date): Date {
  const monday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  return monday;
}

function isoWeek(date: Date): { year: number; week: number } {
  const thursday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  thursday.setUTCDate(thursday.getUTCDate() + 3 - ((thursday.getUTCDay() + 6) % 7));
  const year = thursday.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(year, 0, 4));
  firstThursday.setUTCDate(firstThursday.getUTCDate() + 3 - ((firstThursday.getUTCDay() + 6) % 7));
  return { year, week: 1 + Math.round((thursday.getTime() - firstThursday.getTime()) / (7 * DAY_MS)) };
}

export function finishedWeeks(now = new Date()): FinishedWeek[] {
  const lastSunday = new Date(mondayOfIsoWeek(now).getTime() - DAY_MS);
  const firstMonday = new Date(`${FIRST_ARCHIVE_MONDAY}T00:00:00Z`);
  const weeks: FinishedWeek[] = [];
  for (let monday = firstMonday; monday <= lastSunday; monday = new Date(monday.getTime() + 7 * DAY_MS)) {
    const { year, week } = isoWeek(monday);
    const from = isoDay(monday);
    const to = isoDay(new Date(monday.getTime() + 6 * DAY_MS));
    weeks.push({ key: `${year}-${week}`, year, week, from, to });
  }
  return weeks;
}

export function digestBuildDate(): Date {
  return process.env.SCM_E2E_BUILD_DATE ? new Date(process.env.SCM_E2E_BUILD_DATE) : new Date();
}

export interface PriceChange {
  row: DigestRow;
  prevPrice: number;
  // Day the current price was first observed.
  date: string;
}

export interface NewCoffee {
  row: DigestRow;
  // Day the coffee was first observed.
  date: string;
}

export interface Digest {
  // First and last day covered, ISO dates.
  from: string;
  to: string;
  // False before the scraper has recorded any price at all.
  hasHistory: boolean;
  // True when so much is new at once (the first ever run, or a catalogue
  // refilled after an outage) that listing it all would not be news.
  isBaseline: boolean;
  // True when coffees were left out because we first read their roaster this week, or could read it again.
  hasNewRoasters: boolean;
  newCoffees: NewCoffee[];
  drops: PriceChange[];
  rises: PriceChange[];
}

export interface DigestRow {
  name: string;
  roaster: string;
  price: number;
  weight_g: number;
  variant?: string;
  url: string;
  roast_type: CoffeeRow['roast_type'];
}

function historicalRows(history: Map<string, PricePoint[]>): DigestRow[] {
  const roasters = roasterNames();
  const rows: DigestRow[] = [];
  for (const [key, points] of history) {
    const [url, weight, variant, roastType] = key.split('|');
    const latest = points.at(-1);
    if (!url || !latest?.name || !latest.roaster) continue;
    const row: DigestRow = {
      name: tidyName(latest.name),
      roaster: roasters.get(latest.roaster) ?? latest.roaster,
      url,
      weight_g: Number(weight),
      variant: variant || undefined,
      roast_type: roastType && isRoastType(roastType) ? roastType : null,
      price: latest.price,
    };
    rows.push(row);
  }
  return rows;
}

function historyThrough(history: Map<string, PricePoint[]>, to: string): Map<string, PricePoint[]> {
  return new Map(
    [...history]
      .map(([key, points]) => [key, points.filter((point) => point.date <= to)] as const)
      .filter(([, points]) => points.length > 0),
  );
}

// Above this share of the known roasters' coffees being new in one window, the data
// is a (re)fill, not a week's arrivals.
const BASELINE_NEW_FRACTION = 0.3;
// The same share at one roaster means we could read its shop again. Fewer coffees than
// this are news even so: a small roaster passes the share with one or two.
const REREAD_MIN_NEW = 5;

export const changeRatio = ({ row, prevPrice }: PriceChange) => (row.price - prevPrice) / prevPrice;

// One entry per coffee, its bag sizes together: the size that moved most (then
// the biggest bag) first. Coffees that moved most come first too.
export function changesByCoffee(changes: PriceChange[]): PriceChange[][] {
  const byUrl = new Map<string, PriceChange[]>();
  for (const change of changes) byUrl.set(change.row.url, [...(byUrl.get(change.row.url) ?? []), change]);
  const size = (c: PriceChange) => Math.abs(changeRatio(c));
  const coffees = [...byUrl.values()];
  // Rounded to a tenth of a percent: 8.63 for 11.50 and 34.50 for 46 are the same cut.
  for (const c of coffees)
    c.sort((a, b) => Math.round((size(b) - size(a)) * 1000) || b.row.weight_g - a.row.weight_g);
  return coffees.sort((a, b) => size(b[0]) - size(a[0]));
}

export function buildDigest(now = new Date(), options: { includeDelisted?: boolean } = {}): Digest {
  const to = isoDay(now);
  const from = isoDay(new Date(now.getTime() - (WINDOW_DAYS - 1) * DAY_MS));

  const allHistory = loadPriceHistory();
  const history = historyThrough(allHistory, to);
  const rows = options.includeDelisted ? historicalRows(history) : flattenProducts();
  const tracked = rows
    .map((row) => ({ row, series: seriesFor(history, row) }))
    .filter(({ series }) => series.length > 0);
  for (const item of tracked) item.row = { ...item.row, price: item.series.at(-1)!.price };

  // By URL, not tier: a new pack size doesn't make a known coffee new.
  const firstSeen = new Map<string, string>();
  for (const { row, series } of tracked) {
    const known = firstSeen.get(row.url);
    if (known === undefined || series[0].date < known) firstSeen.set(row.url, series[0].date);
  }

  // A roaster we just added brings coffees new to us, not to the market. One that
  // replaced its whole range within the week looks the same: rare and harmless.
  // Read from the whole history: seriesFor() drops the prices before a correction.
  const readBefore = new Set([...history].filter(([, points]) => points[0].date < from).map(([key]) => key.split('|')[0]));
  const knownRoasters = new Set(rows.filter((row) => readBefore.has(row.url)).map((row) => row.roaster));
  let hasNewRoasters = false;

  // Grinds of one pack can differ in price. The site shows the cheapest one, so only that one is news.
  const packs = new Map<string, (typeof tracked)[number]>();
  for (const pack of tracked) {
    const { row } = pack;
    const key = `${row.url}|${row.weight_g}|${row.roast_type}|${variantLabel(row.variant)}`;
    const known = packs.get(key);
    if (!known || row.price < known.row.price) packs.set(key, pack);
  }

  const newByUrl = new Map<string, NewCoffee>();
  // A coffee sold both as filter and as espresso has a row for each, with one
  // price: that is one change, not two.
  const counted = new Set<string>();
  const drops: PriceChange[] = [];
  const rises: PriceChange[] = [];
  // First recorded on a corrected reading: on sale before, just not readable.
  const wasOnSale = new Set(tracked.filter(({ series }) => series[0].corrected).map(({ row }) => row.url));
  for (const { row, series } of packs.values()) {
    const first = firstSeen.get(row.url)!;
    if (first >= from) {
      // Listed before, and only now with a size without older prices: the other ones are sold out.
      if (wasOnSale.has(row.url) || readBefore.has(row.url)) continue;
      if (!knownRoasters.has(row.roaster)) {
        hasNewRoasters = true;
        continue;
      }
      // One tier is enough — don't list a three-tier product three times.
      if (!newByUrl.has(row.url)) newByUrl.set(row.url, { row, date: first });
      continue;
    }
    const before = series.filter((p) => p.date < from).at(-1);
    const last = series[series.length - 1];
    if (!before || last.date < from) continue;
    const key = `${row.url}|${row.weight_g}|${variantLabel(row.variant)}|${before.price}|${last.price}`;
    if (counted.has(key)) continue;
    counted.add(key);
    const change = { row, prevPrice: before.price, date: last.date };
    if (last.price < before.price) drops.push(change);
    else if (last.price > before.price) rises.push(change);
  }

  // A roaster we could read again is treated like one we just added.
  for (const roaster of [...knownRoasters]) {
    const arrivals = [...newByUrl.values()].filter(({ row }) => row.roaster === roaster);
    const coffees = new Set(tracked.filter(({ row }) => row.roaster === roaster).map(({ row }) => row.url));
    if (arrivals.length < REREAD_MIN_NEW || arrivals.length / coffees.size <= BASELINE_NEW_FRACTION) continue;
    hasNewRoasters = true;
    knownRoasters.delete(roaster);
    for (const { row } of arrivals) newByUrl.delete(row.url);
  }

  const knownRoastersCoffees = new Set(tracked.filter(({ row }) => knownRoasters.has(row.roaster)).map(({ row }) => row.url));
  const newCoffees = [...newByUrl.values()];
  const isBaseline =
    firstSeen.size > 0 &&
    (knownRoasters.size === 0 || newCoffees.length / knownRoastersCoffees.size > BASELINE_NEW_FRACTION);
  // Biggest saving first reads as news; new arrivals alphabetical.
  drops.sort((a, b) => (b.prevPrice - b.row.price) - (a.prevPrice - a.row.price));
  rises.sort((a, b) => (b.row.price - b.prevPrice) - (a.row.price - a.prevPrice));
  newCoffees.sort((a, b) => a.row.name.localeCompare(b.row.name));

  return {
    from,
    to,
    hasHistory: history.size > 0,
    isBaseline,
    hasNewRoasters,
    newCoffees: isBaseline ? [] : newCoffees,
    drops,
    rises,
  };
}
