// Per-origin landing-page data (issue #58): which origins exist, their URL
// slugs, and schema.org JSON-LD for the coffees of one origin. Origin keys
// are the canonical English country names from data/products.yaml (plus
// the "Blend" sentinel), so slugs are stable across languages.
import { flattenProducts, per100g, priceSuspects, type CoffeeRow } from './coffees';

export function originSlug(origin: string): string {
  return origin.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export interface OriginSummary {
  origin: string;
  slug: string;
  coffeeCount: number; // distinct products, not tiers
  roasterCount: number;
  // Packaging-tier rows (weight/roast_type/variant flattened) — what the
  // CoffeeTable on this same page actually lists a row per. Exposed
  // separately from coffeeCount so the intro sentence can say which number
  // it means instead of "58 coffees" one line above a table that reads
  // "105 coffees" for the same origin (origin-page count mismatch).
  tierCount: number;
}

export function listOrigins(): OriginSummary[] {
  const byOrigin = new Map<string, { urls: Set<string>; roasters: Set<string>; tiers: number }>();
  for (const row of flattenProducts()) {
    if (!row.origin) continue;
    let entry = byOrigin.get(row.origin);
    if (!entry) {
      entry = { urls: new Set(), roasters: new Set(), tiers: 0 };
      byOrigin.set(row.origin, entry);
    }
    entry.urls.add(row.url);
    entry.roasters.add(row.roaster);
    entry.tiers += 1;
  }
  return [...byOrigin.entries()]
    .map(([origin, e]) => ({
      origin,
      slug: originSlug(origin),
      coffeeCount: e.urls.size,
      roasterCount: e.roasters.size,
      tierCount: e.tiers,
    }))
    .sort((a, b) => b.coffeeCount - a.coffeeCount || a.origin.localeCompare(b.origin));
}

// All of a big origin's coffees would add over 100 KB to its page.
export const LISTED = 20;

// One coffee as a schema.org Product, the packs we know a price of folded into
// one offer. It links to the roaster's shop, names no seller and claims no
// availability: we sell nothing, and many shops don't state their stock.
export function productJsonLd(coffee: CoffeeRow, packs: CoffeeRow[]) {
  const prices = packs.map((p) => p.price);
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const offers =
    packs.length === 1
      ? {
          '@type': 'Offer',
          price: low.toFixed(2),
          priceCurrency: 'EUR',
          url: coffee.url,
        }
      : {
          '@type': 'AggregateOffer',
          lowPrice: low.toFixed(2),
          highPrice: high.toFixed(2),
          priceCurrency: 'EUR',
          offerCount: packs.length,
          url: coffee.url,
        };
  return {
    '@type': 'Product',
    name: coffee.name,
    url: coffee.url,
    brand: { '@type': 'Brand', name: coffee.roaster },
    ...(packs.length > 0 && { offers }),
  };
}

// schema.org ItemList for one origin's coffees: the first ones on the page,
// cheapest per 100 g first, with the number of all. A coffee whose price is
// unclear isn't listed, but it counts, as it does on the page.
export function originJsonLd(origin: string) {
  const byUrl = new Map<string, CoffeeRow[]>();
  const rows = flattenProducts();
  const isSuspect = priceSuspects(rows);
  const ofOrigin = rows.filter((r) => r.origin === origin);
  const listed = ofOrigin.filter((r) => !isSuspect(r)).sort((a, b) => per100g(a) - per100g(b));
  for (const row of listed) {
    const group = byUrl.get(row.url);
    if (group) group.push(row);
    else byUrl.set(row.url, [row]);
  }

  const items = [...byUrl.values()]
    .slice(0, LISTED)
    .map((packs, i) => ({ '@type': 'ListItem', position: i + 1, item: productJsonLd(packs[0], packs) }));

  return { '@type': 'ItemList', numberOfItems: new Set(ofOrigin.map((r) => r.url)).size, itemListElement: items };
}
