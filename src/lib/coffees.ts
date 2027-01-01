// Build-time data layer for the coffee table: reads data/products.yaml +
// roasters.yaml and flattens ok-status products into one row per packaging
// tier. Lives outside the component so another view (per-roaster page, map)
// can reuse it, and so it's unit-testable without rendering.
import { isBagRoast } from './coffeeTable';
import { tidyName } from './tidyName';
import { fold } from './fold';
import fs from 'node:fs';
import path from 'node:path';
import { load } from 'js-yaml';

// `url` traces back to a scraped/discovered link — attacker-influenced
// data. Astro escapes text but does NOT neutralize dangerous URL schemes in
// href attributes, so a poisoned page yielding a `javascript:`/`data:` URL
// would run on click (DOM XSS). Allow only http(s) absolute URLs and
// root-relative paths; everything else renders as "#".
export function safeUrl(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '#';
  const s = raw.trim();
  if (s.startsWith('/') && !s.startsWith('//')) return s; // root-relative, no scheme
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? s : '#';
  } catch {
    return '#';
  }
}

// Mirrors data/products.schema.yaml's roast_type enum — the canonical
// English keys stored in data/products.yaml.
export type RoastType = 'filter' | 'espresso' | 'nespresso' | 'drip-bag';

// What the roast filter and data-roast call a coffee without a roast type. The data keeps null.
export const ROAST_NOT_STATED = 'not-stated';

const variantParts = (text: string) => {
  const parts: string[] = [];
  let start = 0;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if ('([{'.includes(char)) depth++;
    else if (')]}'.includes(char)) depth = Math.max(0, depth - 1);
    else if (char === ',' && depth === 0) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts;
};

// Packaging variants are raw shop option strings. Grind choices say nothing
// about the pack, while the remaining text can describe its roast or blend.
export const variantLabel = (variant?: string) => {
  const label = variant ? variant.replace(/^[^:]*:\s*/, '').trim() : '';
  if (!label || label === '.' || /^\d+\s*g$/i.test(label)) return '';
  const kept = variantParts(label).filter((part) => {
    const folded = fold(part);
    return folded && !/(zrn|mlet|mlie)/.test(folded);
  });
  return kept.join(', ');
};

interface ProductTier {
  weight_g: number;
  price: number;
  // Present only when this product sells the same weight in more than one
  // form (e.g. whole bean vs ground) — disambiguates such tiers from one
  // another. Absent on every other tier.
  variant?: string;
}

interface ProductEntry {
  name: string;
  url: string;
  origin: string;
  process: string | null;
  // null when the shop doesn't state it (#373).
  roast_type: RoastType | null;
  status: string;
  last_seen: string;
  packaging: ProductTier[];
  // Present only on multi-origin blends (origin === "Blend", issue #91);
  // blend_origins lists the component countries when the page stated them.
  blend?: true;
  blend_origins?: string[];
  is_decaffeinated?: boolean;
  stock_status?: string;
}

interface Roaster {
  name: string;
  slug: string;
  url: string;
}

export interface CoffeeRow {
  name: string;
  roaster: string;
  origin: string;
  process: string | null;
  roast_type: RoastType | null;
  price: number;
  weight_g: number;
  // Present only when this row's weight collides with a sibling tier of
  // the same product (e.g. whole bean vs ground) — undefined for every
  // other row, dropped by JSON.stringify same as blend/blend_origins below.
  variant?: string;
  url: string;
  last_seen: string;
  // Only set on blends (issue #93) — undefined keys are dropped by
  // JSON.stringify, so coffees.json stays clean for single-origin rows.
  blend?: true;
  blend_origins?: string[];
  is_decaffeinated?: boolean;
  // Only set on coffees that can be ordered but aren't in stock yet.
  stock_status?: 'pre-order';
}

// Sold-out coffees aren't listed anywhere on the site (#142). The next scrape
// after a restock brings them back.
export const isListed = (product: { status: string; stock_status?: string | null }) =>
  product.status === 'ok' && product.stock_status !== 'out-of-stock';

// Parsed once per version of a file: every page of a build asks for it several times.
const parsed = new Map<string, { mtimeMs: number; data: unknown }>();
export function loadYaml<T>(relativePath: string): T {
  const file = path.join(process.cwd(), relativePath);
  let mtimeMs: number;
  try {
    mtimeMs = fs.statSync(file).mtimeMs;
  } catch (error) {
    throw new Error(`Failed to load ${relativePath}: file is missing or unreadable`, { cause: error });
  }
  let entry = parsed.get(file);
  if (entry?.mtimeMs !== mtimeMs) {
    try {
      const data = load(fs.readFileSync(file, 'utf8'));
      if (data == null) throw new Error('empty YAML document');
      parsed.set(file, (entry = { mtimeMs, data }));
    } catch (error) {
      throw new Error(`Failed to load ${relativePath}: invalid YAML or unreadable file`, { cause: error });
    }
  }
  return entry.data as T;
}

// Decaf is a property of the coffee, not a roast type (issue #239). Entries
// extracted before the flag existed lack it, and a page can say so only in
// the product name, so the name counts too.
function isDecaf(product: ProductEntry): boolean {
  return product.is_decaffeinated === true || /decaf|bezkofe/i.test(product.name);
}

// Explodes each listed product's packaging tiers into flat rows, joined
// with the roaster's display name from roasters.yaml by slug — mirrors
// scraper/scrape.py's old flatten_to_coffees(), now run at site-build time
// instead of by the Python scraper.
export function flattenProducts(): CoffeeRow[] {
  const roasterData = loadYaml<unknown>('roasters.yaml');
  if (typeof roasterData !== 'object' || roasterData === null || !Array.isArray((roasterData as { roasters?: unknown }).roasters)) {
    throw new Error('Failed to load roasters.yaml: invalid data structure');
  }
  const roasterList = (roasterData as { roasters: Roaster[] }).roasters;
  const roasterBySlug = new Map(roasterList.map((r) => [r.slug, r]));
  const products = loadYaml<unknown>('data/products.yaml');
  if (typeof products !== 'object' || products === null || Array.isArray(products)) {
    throw new Error('Failed to load data/products.yaml: invalid data structure');
  }
  const productData = products as Record<string, ProductEntry[]>;

  const seen = new Set<string>();
  const rows: CoffeeRow[] = [];
  for (const [slug, entries] of Object.entries(productData)) {
    // products.yaml keeps entries for roasters since dropped from
    // roasters.yaml — nothing scrapes those any more, so never list them.
    const roasterName = roasterBySlug.get(slug)?.name;
    if (roasterName === undefined) continue;
    for (const product of entries) {
      if (!isListed(product)) continue;
      for (const tier of product.packaging ?? []) {
        const key = `${product.url}|${tier.weight_g}|${product.roast_type}|${tier.variant ?? ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push({
          name: tidyName(product.name),
          roaster: roasterName,
          origin: product.origin,
          process: product.process,
          roast_type: product.roast_type,
          price: tier.price,
          weight_g: tier.weight_g,
          ...(tier.variant && { variant: tier.variant }),
          url: product.url,
          last_seen: product.last_seen,
          ...(product.blend === true && {
            blend: true as const,
            ...(product.blend_origins?.length && { blend_origins: product.blend_origins }),
          }),
          ...(isDecaf(product) && { is_decaffeinated: true }),
          ...(product.stock_status === 'pre-order' && { stock_status: 'pre-order' as const }),
        });
      }
    }
  }
  return rows;
}

// What every page says about the catalogue: how much is in it and the day a
// shop was last read.
export function catalogueSummary() {
  const rows = flattenProducts();
  return {
    coffees: new Set(rows.map((r) => r.url)).size,
    roasters: new Set(rows.map((r) => r.roaster)).size,
    lastUpdated: rows.reduce((max, r) => (r.last_seen && r.last_seen > max ? r.last_seen : max), ''),
  };
}

export const per100g = (row: CoffeeRow) => (row.price / row.weight_g) * 100;

// Shops say when they sell capsules or drip bags, so a coffee whose roast type isn't stated counts as a bag.
export const isBag = (row: CoffeeRow) => isBagRoast(row.roast_type);

// Several coffees sold together: "SET Výberových káv", "Spoznaj 5 káv na zalievanú". Several packs of one
// coffee ("Brazília 4x1kg", "City Blend 5+1") aren't a set, and "Mix" or "Duo" alone can name a blend.
const SET_NAMES = [
  /(^|\s)(set|sada|degustačný balík|balíče?k|krabička|bundle|(tasting|four|six) pack)(\s|$)/i,
  /\d+ káv[ay]?(\s|$)|^\d+ ?x.* kávy(\s|$)/i,
  // "Ochutnávkový mix", "Mix espresso káv 5+1", "MIX blendy zrnková káva 4x1kg"
  /(^|\s)(ochutnávkový mix|mix (.* )?(kávy?|blendy)\s.*\d ?[x+] ?\d)/i,
  /é duo(\s|$)/i, // "Bezkofeínové DUO"
  /spoznaj najpredávanejšie \d/i,
  /^trio bestseller$/i,
];
export const isSet = (c: CoffeeRow) => SET_NAMES.some((words) => words.test(c.name));

// Several packs of one coffee at one price: "Brazil Santos 5+1", "Offiska 10x1kg".
export const isMultipack = (c: CoffeeRow) => /\d ?[x×+] ?\d/i.test(c.name);

// Which coffees a page shows; every field left out means "any".
export interface CoffeeSelection {
  roastType?: RoastType;
  origin?: string;
  // Only multi-origin blends.
  blend?: true;
  decaf?: boolean;
}

export function selectCoffees(rows: CoffeeRow[], { roastType, origin, blend, decaf }: CoffeeSelection): CoffeeRow[] {
  return rows.filter(
    (c) =>
      (!roastType || c.roast_type === roastType) &&
      (!origin || c.origin === origin) &&
      (!decaf || c.is_decaffeinated) &&
      (!blend || c.origin === 'Blend'),
  );
}

// Each coffee once, at its cheapest weight, cheapest first. Probable scrape
// errors are left out.
export function coffeesByPrice(): CoffeeRow[] {
  const rows = flattenProducts();
  const isSuspect = priceSuspects(rows);
  const seen = new Set<string>();
  return rows
    .filter((r) => r.weight_g && !isSuspect(r))
    .sort((a, b) => per100g(a) - per100g(b))
    .filter((r) => {
      const key = `${r.url}|${r.roast_type}`;
      return !seen.has(key) && seen.add(key);
    });
}

// A product that lists one price for several different weights is almost
// certainly a scrape error (e.g. €34.00 for 1000 g, 2200 g and 3000 g alike).
// Returns a check for such rows.
export function priceSuspects(rows: CoffeeRow[]): (row: Pick<CoffeeRow, 'url' | 'price'>) => boolean {
  const weights = new Map<string, Set<number>>();
  for (const r of rows) {
    const key = `${r.url}|${r.price}`;
    if (!weights.has(key)) weights.set(key, new Set());
    weights.get(key)!.add(r.weight_g);
  }
  return (r) => (weights.get(`${r.url}|${r.price}`)?.size ?? 0) > 1;
}
