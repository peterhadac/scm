// The pages about one roaster and about one coffee (#377): their addresses and
// what they show. Why the addresses look like this, and what happens to them
// when a coffee is delisted: docs/adr/0006-addresses-of-coffee-pages.md.
import { createHash } from 'node:crypto';
import {
  coffeesByPrice,
  flattenProducts,
  isBag,
  loadYaml,
  per100g,
  priceSuspects,
  type CoffeeRow,
  type ProductEntry,
  type Roaster,
} from './coffees';
import { fold } from './fold';
import { LISTED, productJsonLd } from './origins';
import { firstNames } from './priceHistory';

export interface Pack {
  row: CoffeeRow;
  // More than one when the pack costs the same in each.
  roasts: CoffeeRow['roast_type'][];
  // Probably a scrape error (priceSuspects()).
  unclear: boolean;
}

export interface Coffee {
  // Below the base and the language, e.g. "/roasters/goriffee/kenya-aa/".
  path: string;
  // The coffee at its cheapest pack per 100 g.
  main: CoffeeRow;
  // No pack has a price per 100 g we trust.
  unclear: boolean;
  soldOut: boolean;
  // null: the shop doesn't state the roast (#373).
  roasts: CoffeeRow['roast_type'][];
  // Lightest first.
  packs: Pack[];
}

export interface RoasterPage {
  path: string;
  name: string;
  slug: string;
  url: string;
  city?: string;
  // Cheapest first; sold-out coffees are left out, as everywhere.
  coffees: Coffee[];
  // Coffees not listed because the shop's page leaves out a fact we need.
  heldBack: number;
  // The last day we read the shop, "" before the first time.
  lastRead: string;
  // How the last run went, missing before the first one: Architecture.md.
  lastRun?: { status: string; last_run: string };
}

const slugify = (text: string) => fold(text).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// The last part of the shop's own address for the coffee. It stays the same
// when the name or the price changes, and usually when the shop moves its pages.
export function coffeeSlug(url: string, firstName: string): string {
  const parts = URL.canParse(url) ? new URL(url).pathname.split('/').filter(Boolean) : [];
  let last = parts.at(-1) ?? '';
  try {
    last = decodeURIComponent(last);
  } catch {
    // A stray "%" in the address: keep it as it is.
  }
  // PrestaShop puts the product's and its chosen option's number in front.
  const slug = slugify(last.replace(/^\d+-(\d+-)?(?=.*\.html$)/, '').replace(/\.html?$/, ''));
  // Some shops use only a number or an id nobody can read.
  const readable = /[a-z]/.test(slug) && !/^[0-9a-f]{8}(-?[0-9a-f]{4}){3}-?[0-9a-f]{12}$/.test(slug);
  if (!readable) return slugify(firstName) || 'coffee';
  // Some shops put the product's number before its name, and only that tells
  // two sizes of one coffee apart: /polozka/7570/mozaika-100/.
  const number = parts.at(-2) ?? '';
  return /^\d+$/.test(number) ? `${slug}-${number}` : slug;
}

// The address of every coffee, by its URL at the shop. Of two coffees that
// claim the same one, the coffee recorded first gets it.
export function coffeePaths(coffees: { url: string; name: string; roasterSlug: string }[], names: Map<string, string>) {
  const age = new Map([...names.keys()].map((url, i) => [url, i]));
  const paths = new Map<string, string>();
  const taken = new Set<string>();
  for (const { url, name, roasterSlug } of coffees.toSorted((a, b) => (age.get(a.url) ?? Infinity) - (age.get(b.url) ?? Infinity) || 0)) {
    if (paths.has(url)) continue;
    const plain = `/roasters/${roasterSlug}/${coffeeSlug(url, names.get(url) ?? name)}`;
    const path = taken.has(plain) ? `${plain}-${createHash('sha256').update(url).digest('hex').slice(0, 6)}` : plain;
    taken.add(path);
    paths.set(url, `${path}/`);
  }
  return paths;
}

// The statuses after which nothing of the shop was read (Architecture.md).
export const readsShop = (status: string) => status !== 'failed' && status !== 'needs_js';

const tracked = () => loadYaml<{ roasters: Roaster[] }>('roasters.yaml').roasters;

// Every coffee with a page: those on sale, and those sold out for now.
export function listCoffees(): Coffee[] {
  const rows = flattenProducts({ soldOut: true });
  const isUnclear = priceSuspects(rows);
  const slugs = new Map(tracked().map((r) => [r.name, r.slug]));
  const paths = coffeePaths(rows.map((r) => ({ ...r, roasterSlug: slugs.get(r.roaster)! })), firstNames());

  const byUrl = new Map<string, CoffeeRow[]>();
  for (const row of rows) byUrl.set(row.url, [...(byUrl.get(row.url) ?? []), row]);
  return [...byUrl].map(([url, own]) => {
    const packs = new Map<string, Pack>();
    for (const row of own.toSorted((a, b) => a.weight_g - b.weight_g || a.price - b.price)) {
      const key = `${row.weight_g}|${row.variant ?? ''}|${row.price}`;
      const same = packs.get(key);
      if (same) same.roasts.push(row.roast_type);
      else packs.set(key, { row, roasts: [row.roast_type], unclear: isUnclear(row) });
    }
    const clear = own.filter((r) => !isUnclear(r)).sort((a, b) => per100g(a) - per100g(b));
    return {
      path: paths.get(url)!,
      main: clear[0] ?? own[0],
      unclear: clear.length === 0,
      soldOut: own.every((r) => r.stock_status === 'out-of-stock'),
      roasts: [...new Set(own.map((r) => r.roast_type))],
      packs: [...packs.values()],
    };
  });
}

export function listRoasters(): RoasterPage[] {
  const coffees = listCoffees();
  const products = loadYaml<Record<string, ProductEntry[] | undefined>>('data/products.yaml');
  const runs = loadYaml<Record<string, RoasterPage['lastRun']>>('data/scrape_status.yaml');
  return tracked().map(({ name, slug, url, metadata }) => {
    // None yet for a roaster added since the last run.
    const entries = products[slug] ?? [];
    const lastRun = runs[slug];
    const read = entries.map((e) => e.last_seen);
    if (lastRun && readsShop(lastRun.status)) read.push(lastRun.last_run);
    return {
      path: `/roasters/${slug}/`,
      name,
      slug,
      url,
      city: metadata?.city,
      coffees: coffees
        .filter((c) => c.main.roaster === name && !c.soldOut)
        .sort((a, b) => Number(a.unclear) - Number(b.unclear) || per100g(a.main) - per100g(b.main)),
      heldBack: new Set(entries.filter((e) => e.status === 'incomplete').map((e) => e.url)).size,
      lastRead: read.sort().at(-1) ?? '',
      lastRun,
    };
  });
}

// Other roasters' coffees to weigh this one against: the same roast, and decaf
// only with decaf. The same origin comes first, unless it costs over twice or
// under half as much; then the closest price per 100 g.
export function comparableCoffees({ main, unclear, roasts }: Coffee, candidates = coffeesByPrice()) {
  const price = unclear ? null : per100g(main);
  const ratio = (c: CoffeeRow) => (price ? Math.max(per100g(c) / price, price / per100g(c)) : 1);
  const isNear = (c: CoffeeRow) => c.origin === main.origin && ratio(c) <= 2;
  // Nobody knows the roast: anything sold as a bag of beans.
  const matchesRoast = (c: CoffeeRow) => (roasts.includes(null) ? isBag(c) : roasts.includes(c.roast_type));
  const seen = new Set<string>();
  const closest = candidates
    .filter((c) => c.roaster !== main.roaster && matchesRoast(c) && !c.is_decaffeinated === !main.is_decaffeinated)
    .sort((a, b) => Number(isNear(b)) - Number(isNear(a)) || ratio(a) - ratio(b))
    // A coffee sold in both roasts is still one coffee.
    .filter((c) => !seen.has(c.url) && seen.add(c.url));
  // In whole cents, as shown: €5.31 isn't less than €5.31.
  const cents = (euros: number) => Math.round(euros * 100);
  const isCheaper = (c: CoffeeRow) => price !== null && cents(per100g(c)) < cents(price);
  return {
    cheaper: closest.filter(isCheaper).slice(0, 2),
    others: closest.filter((c) => !isCheaper(c)).slice(0, 2),
  };
}

// For Layout's `jsonLd`. A sold-out coffee has no offer, and an unclear price
// isn't part of one.
export const coffeeJsonLd = ({ main, packs, soldOut }: Coffee) =>
  productJsonLd(main, soldOut ? [] : packs.filter((p) => !p.unclear).map((p) => p.row));

// The roaster, and its first coffees with their pages here. `address` makes a
// full address from a path.
export const roasterJsonLd = ({ name, url, city, coffees }: RoasterPage, address: (path: string) => string) => [
  {
    '@type': 'Organization',
    name,
    url,
    ...(city && { address: { '@type': 'PostalAddress', addressLocality: city, addressCountry: 'SK' } }),
  },
  ...(coffees.length > 0
    ? [
        {
          '@type': 'ItemList',
          numberOfItems: coffees.length,
          itemListElement: coffees.slice(0, LISTED).map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.main.name, url: address(c.path) })),
        },
      ]
    : []),
];

// "250 g, Mletá". Shops write the variant as "Option: value"; one that is only
// a weight repeats what the pack already says.
export function packName({ weight_g, variant = '' }: CoffeeRow): string {
  const value = variant.replace(/^[^:]*:\s*/, '').trim();
  return `${weight_g} g${value && !/^\d+\s*g$/i.test(value) ? `, ${value}` : ''}`;
}
