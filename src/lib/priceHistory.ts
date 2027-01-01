// Build-time reader for data/price_history.csv (issue #54) — the
// append-only price time series the scraper maintains (issue #41, one row
// per (date, roaster, url, weight_g, variant, roast_type) observation,
// appended only on change). `variant` disambiguates two tiers that share a
// weight (e.g. whole bean vs ground) — "" for rows without one, including every row
// written before this column existed. `roast_type` is set only for a URL the
// scraper split into one entry per roast type, "" otherwise. Returns one
// chronological series per (url, weight_g, variant, roast_type) so
// CoffeeTable can draw sparklines and price-drop badges without cross-contaminating unrelated same-weight
// tiers. The file not existing yet (it appears with the first scrape after
// #50) — or any row being malformed — must degrade to "no history", never
// break the build.
import fs from 'node:fs';
import path from 'node:path';
import type { RoastType } from './coffees';

const ROAST_TYPES: RoastType[] = ['filter', 'espresso', 'nespresso', 'drip-bag'];

export function isRoastType(value: string): value is RoastType {
  return ROAST_TYPES.some((roast) => roast === value);
}

export interface PricePoint {
  date: string;
  price: number;
  // Copied from the CSV so finished-week pages can keep delisted coffees.
  roaster?: string;
  name?: string;
  // The shop's price as first read by the extraction rules, where the old AI
  // extraction had recorded another one: not a price change.
  corrected?: true;
}

// Minimal RFC-4180-ish line splitter: the `name` column is quoted by
// Python's csv writer whenever it contains a comma/quote, and pulling in a
// CSV dependency for one small file isn't worth it.
export function splitCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

function historyKey(url: string, weightG: number, variant = '', roastType = ''): string {
  return `${url}|${weightG}|${variant}|${roastType}`;
}

// The observations for one table row. Rows recorded without a roast type
// apply to every roast type of that URL; rows recorded with one apply only
// to it, so the two are merged.
export function seriesFor(
  history: Map<string, PricePoint[]>,
  row: { url: string; weight_g: number; variant?: string; roast_type: string | null },
): PricePoint[] {
  const shared = history.get(historyKey(row.url, row.weight_g, row.variant)) ?? [];
  const own = (row.roast_type && history.get(historyKey(row.url, row.weight_g, row.variant, row.roast_type))) || [];
  // A correction of the same pack in another roast shows that the shared price before it was misread too.
  const corrections = own.length === 0 ? [] : ROAST_TYPES.flatMap((roast) =>
    (history.get(historyKey(row.url, row.weight_g, row.variant, roast)) ?? []).filter((p) => p.corrected && p.date <= own[0].date));
  const trusted = shared.filter((p) => corrections.every((c) => p.date >= c.date));
  const series = own.length === 0 ? shared : [...trusted, ...own].sort((a, b) => a.date.localeCompare(b.date));
  // What was recorded before a correction was misread.
  return series.slice(Math.max(0, series.findLastIndex((p) => p.corrected)));
}

// Read once per version of the file, like the YAML in coffees.ts.
let loaded: { file: string; mtimeMs: number; series: Map<string, PricePoint[]> } | undefined;

export function loadPriceHistory(
  relativePath = 'data/price_history.csv',
): Map<string, PricePoint[]> {
  const series = new Map<string, PricePoint[]>();
  const file = path.join(process.cwd(), relativePath);
  if (!fs.existsSync(file)) return series;
  const { mtimeMs } = fs.statSync(file);
  if (loaded?.file === file && loaded.mtimeMs === mtimeMs) return loaded.series;
  loaded = { file, mtimeMs, series };

  // Python's csv writer ends rows with \r\n; a plain '\n' split would leave
  // the '\r' in the last column and give those rows a key nothing looks up.
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  // Header order is a contract with the scraper's PRICE_HISTORY_COLUMNS:
  // date,roaster,url,weight_g,price,name,variant,roast_type,correction — a row
  // written before one of the last three columns existed simply lacks that field, so
  // it comes back `undefined` and falls through to "" below, same as an
  // explicitly blank value.
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const [date, roaster, url, weightRaw, priceRaw, name, variantRaw, roastTypeRaw, correctionRaw] = splitCsvLine(line);
    const weightG = Number.parseInt(weightRaw, 10);
    const price = Number.parseFloat(priceRaw);
    if (!date || !url || Number.isNaN(weightG) || Number.isNaN(price)) continue;
    const key = historyKey(url, weightG, variantRaw || '', roastTypeRaw || '');
    const point: PricePoint = {
      date,
      price,
      ...(roaster && { roaster }),
      ...(name && { name }),
      ...(correctionRaw === '1' && { corrected: true as const }),
    };
    const points = series.get(key);
    if (points) points.push(point);
    else series.set(key, [point]);
  }
  // Rows are appended chronologically by the scraper, but sort defensively —
  // a hand-edit or merge shouldn't quietly flip a sparkline's direction.
  for (const points of series.values()) {
    points.sort((a, b) => a.date.localeCompare(b.date));
  }
  // Rows written before the variant column existed collapse same-weight
  // variants into one key, leaving several observations with the same date
  // but different prices (e.g. a 1000 g whole-bean/ground pair recorded as
  // two `url|1000|` rows per run). Every read of such a series is poisoned
  // — the digest reported them as price "rises" from a price to itself,
  // and a sparkline would zigzag between the variants — so drop the whole
  // series rather than guess which observation belongs to which tier.
  // Exact same-date same-price duplicates (a hand-edit or merge artifact)
  // are collapsed first and don't disqualify a series.
  for (const [key, points] of series) {
    const seen = new Set<string>();
    const deduped = points.filter((p) => {
      const id = `${p.date}|${p.price}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    if (new Set(deduped.map((p) => p.date)).size !== deduped.length) {
      series.delete(key);
    } else if (deduped.length !== points.length) {
      series.set(key, deduped);
    }
  }
  return series;
}

// Points string for an inline <polyline> sparkline, normalized into a
// width x height box (y inverted: SVG y grows downward, prices up).
export function sparklinePoints(
  points: PricePoint[],
  width = 56,
  height = 14,
  pad = 1.5,
): string {
  const prices = points.map((p) => p.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const span = max - min || 1;
  const innerW = width - 2 * pad;
  const innerH = height - 2 * pad;
  const step = points.length > 1 ? innerW / (points.length - 1) : 0;
  return points
    .map((p, i) => {
      const x = pad + i * step;
      const y = pad + innerH * (1 - (p.price - min) / span);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}
