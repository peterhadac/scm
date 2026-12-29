// What the Instagram posts say (drawn by `pnpm instagram`): rankings of what the
// catalogue knows, prices and counts. We have no ratings, so no post claims a "best".
import { coffeesByPrice, flattenProducts, isBag, per100g, type CoffeeRow } from './coffees';
import { daysSince } from './coffeeTable';
import { formatDate, formatEur, localizedOrigin, type Lang } from './i18n';
import { listOrigins } from './origins';
import { loadPriceHistory, seriesFor } from './priceHistory';

export interface PostRow {
  origin: string;
  name: string;
  detail?: string;
  value: string;
  // The number behind `value`, which the bar and the shade show.
  amount: number;
  // "▲ 0,20", "▼ 3" or "=" since the last post; missing when there is nothing to compare with.
  trend?: string;
}

export interface Post {
  slug: string;
  cadence: 'weekly' | 'monthly';
  shape: 'list' | 'wheel';
  title: string;
  subtitle: string;
  rows: PostRow[];
  caption: string;
}

// Flags are the two letters of the country's ISO code.
const ISO: Record<string, string> = {
  Ethiopia: 'ET', Brazil: 'BR', Colombia: 'CO', Kenya: 'KE', Guatemala: 'GT', Rwanda: 'RW', Burundi: 'BI',
  Honduras: 'HN', Peru: 'PE', Mexico: 'MX', Nicaragua: 'NI', 'Costa Rica': 'CR', Panama: 'PA', 'El Salvador': 'SV',
  Bolivia: 'BO', Ecuador: 'EC', Vietnam: 'VN', Indonesia: 'ID', India: 'IN', Yemen: 'YE', China: 'CN', Tanzania: 'TZ',
  Uganda: 'UG', Malawi: 'MW', Zambia: 'ZM', 'Papua New Guinea': 'PG', 'South Africa': 'ZA',
  'Democratic Republic of the Congo': 'CD', 'Ivory Coast': 'CI', 'Dominican Republic': 'DO', Jamaica: 'JM', Cuba: 'CU',
  Haiti: 'HT', Philippines: 'PH', Thailand: 'TH', Myanmar: 'MM', Laos: 'LA', 'Timor-Leste': 'TL', Nepal: 'NP',
  Zimbabwe: 'ZW', Venezuela: 'VE', 'Puerto Rico': 'PR', Australia: 'AU',
};
// A blend has no country, so it gets the globe.
export const flag = (origin: string) =>
  ISO[origin]?.replace(/./g, (c) => String.fromCodePoint(0x1f1a5 + c.charCodeAt(0))) ?? '🌍';

const weight = (g: number, lang: Lang) =>
  g >= 1000 ? `${(g / 1000).toLocaleString(lang === 'sk' ? 'sk-SK' : 'en-IE')} kg` : `${g} g`;

const median = (sorted: number[]) => {
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

const firstPer = <T>(items: T[], key: (item: T) => string) => {
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(key(item)) && seen.add(key(item)));
};

// Before this day the shops were read by an AI that missed most coffees, and then not at all for
// months: a difference across it is ours, not the market's.
const COMPARABLE_FROM = '2026-12-29';
const DAYS = { weekly: 7, monthly: 30 };

// The day a post compares itself with, or null when that is too long ago to compare.
export function trendDay(cadence: Post['cadence']): string | null {
  const latest = flattenProducts().map((r) => r.last_seen).sort().at(-1);
  if (!latest) return null;
  const day = new Date(Date.parse(latest) - DAYS[cadence] * 86_400_000).toISOString().slice(0, 10);
  return day >= COMPARABLE_FROM ? day : null;
}

const trend = (change: number, format: (n: number) => string) => {
  const size = format(Math.abs(change));
  return size === format(0) ? '=' : `${change > 0 ? '▲' : '▼'} ${size}`;
};

// Several coffees sold together: "SET Výberových káv", "Spoznaj 5 káv na zalievanú".
const isSet = (c: CoffeeRow) => /(^|\s)(set|sada|balíček|tasting pack)(\s|$)|\d+ káv[ay]?(\s|$)/i.test(c.name);

// Shops sell some blends for filter too that are made for espresso or milk: "CAPPUCCINO BLEND", or
// "65/35" for arabica and robusta. The data doesn't hold the robusta, so only the name can tell.
const isMilkBlend = (c: CoffeeRow) => /cappuccin|robust|(?<!\d)\d\d ?[/:] ?\d\d(?!\d)/i.test(c.name);

const TAGS = '#vyberovakava #kava #slovenskepraziarne #specialtycoffee #slovakia #coffeelovers';

// `monthAgo`: what flattenProducts() gave on trendDay('monthly').
export function buildPosts(lang: Lang, host: string, now = Date.now(), monthAgo: CoffeeRow[] = []): Post[] {
  const t = (en: string, sk: string) => (lang === 'sk' ? sk : en);
  // A price nobody has confirmed for three weeks doesn't go in a picture that can't be corrected.
  const fresh = coffeesByPrice().filter((c) => isBag(c) && daysSince(c.last_seen, now) <= 21);
  if (!fresh.length) throw new Error('No coffee was read in the last 21 days: update data/ first.');
  const asOf = formatDate(fresh.map((c) => c.last_seen).sort().at(-1)!, lang);
  const more = t(`Every coffee and price: ${host}`, `Všetky kávy a ceny: ${host}/sk`);
  const caption = (...lines: string[]) => [...lines, more, TAGS].join('\n\n') + '\n';

  const history = loadPriceHistory();
  const per100gOn = (c: CoffeeRow, day: string | null) => {
    const price = day && seriesFor(history, c).filter((p) => p.date <= day).at(-1)?.price;
    return price ? (price / c.weight_g) * 100 : null;
  };
  const cents = (n: number) => n.toLocaleString(lang === 'sk' ? 'sk-SK' : 'en-IE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const [weekAgo, monthDay] = [trendDay('weekly'), trendDay('monthly')];
  // Said only on a post that shows some trend.
  const changes = (rows: PostRow[], day: string | null) =>
    day && rows.some((r) => r.trend) ? t(`, change since ${formatDate(day, lang)}`, `, zmena od ${formatDate(day, lang)}`) : '';

  // One coffee per roaster, or the few cheapest shops would fill the list.
  const cheapest = (roast: 'filter' | 'espresso'): Post => {
    const rows = firstPer(fresh.filter((c) => c.roast_type === roast && !isSet(c) && !(roast === 'filter' && isMilkBlend(c))), (c) => c.roaster)
      .slice(0, 20)
      .map((c: CoffeeRow): PostRow => {
        const before = per100gOn(c, weekAgo);
        return {
          origin: c.origin,
          name: c.name,
          detail: `${c.roaster}, ${weight(c.weight_g, lang)}`,
          value: formatEur(per100g(c), lang),
          amount: per100g(c),
          ...(before && { trend: trend(per100g(c) - before, cents) }),
        };
      });
    const title = t(`${rows.length} cheapest ${roast} coffees`, `${rows.length} najlacnejších káv na ${roast}`);
    return {
      slug: `cheapest-${roast}`,
      cadence: 'weekly',
      shape: 'list',
      title,
      subtitle:
        t(`Price per 100 g, one per roaster, ${asOf}`, `Cena za 100 g, jedna z pražiarne, ${asOf}`) + changes(rows, weekAgo),
      rows,
      caption: caption(
        t(`${title} from Slovak roasters ☕`, `${title} zo slovenských pražiarní ☕`),
        t(
          `We compared the price per 100 g and took each roaster's cheapest coffee, at its cheapest pack. Prices as of ${asOf}.`,
          `Porovnali sme cenu za 100 g a z každej pražiarne vybrali najlacnejšiu kávu v najvýhodnejšom balení. Ceny k ${asOf}.`,
        ),
        ...(roast === 'filter'
          ? [t('We left out sets, and blends whose name says robusta or cappuccino.', 'Vynechali sme sady a zmesi, ktoré majú v názve robustu alebo cappuccino.')]
          : []),
        t('Which one have you tried?', 'Ktorú z nich ste už pili?'),
      ),
    };
  };

  const countries = listOrigins().filter((o) => o.origin !== 'Blend');
  // Countries tied with the first one left out are left out too.
  const top = countries.slice(0, 30).filter((o) => o.coffeeCount > (countries[30]?.coffeeCount ?? 0));
  // Only at roasters we already read a month ago: a newly added one isn't new coffee on the market.
  const known = new Set(monthAgo.map((r) => r.roaster));
  const count = (rows: CoffeeRow[], origin: string) =>
    new Set(rows.filter((r) => r.origin === origin && known.has(r.roaster)).map((r) => r.url)).size;
  const current = flattenProducts();
  const originRows = top.map(
    (o): PostRow => ({
      origin: o.origin,
      name: localizedOrigin(o.origin, lang)!,
      value: String(o.coffeeCount),
      amount: o.coffeeCount,
      ...(known.size && { trend: trend(count(current, o.origin) - count(monthAgo, o.origin), String) }),
    }),
  );
  const origins: Post = {
    slug: 'origins',
    cadence: 'monthly',
    shape: 'list',
    title: t('Where our coffee comes from', 'Odkiaľ je naša káva'),
    subtitle: t(
      `Single origins at Slovak roasters, ${asOf}`,
      `Počet jednodruhových káv, ${asOf}`,
    ) + changes(originRows, monthDay),
    rows: originRows,
    caption: caption(
      t('Where does the coffee from Slovak roasters come from? 🌍', 'Odkiaľ pochádza káva zo slovenských pražiarní? 🌍'),
      t(
        `The number of single origins on sale from each country, blends not counted. As of ${asOf}.`,
        `Počet jednodruhových káv v ponuke podľa krajiny pôvodu, zmesi nerátame. Stav k ${asOf}.`,
      ),
      ...(changes(originRows, monthDay)
        ? [t('The change counts only roasters we already followed a month ago.', 'Zmenu počítame len v pražiarňach, ktoré sme sledovali už pred mesiacom.')]
        : []),
      t('Which country is your favourite?', 'Ktorá krajina je vaša obľúbená?'),
    ),
  };

  const onePerCoffee = firstPer(fresh, (c) => c.url);
  const priceRows = countries
    .slice(0, 12)
    .map((o) => ({ origin: o.origin, coffees: onePerCoffee.filter((c) => c.origin === o.origin) }))
    .filter(({ coffees }) => coffees.length)
    .map(({ origin, coffees }): PostRow => {
      const middle = (prices: number[]) => median(prices.sort((a, b) => a - b));
      const amount = middle(coffees.map(per100g));
      // The same coffees then and now, or a coffee that came or went would look like a price change.
      const then = coffees.flatMap((c) => per100gOn(c, monthDay) ?? []);
      const same = coffees.filter((c) => per100gOn(c, monthDay)).map(per100g);
      return {
        origin,
        name: localizedOrigin(origin, lang)!,
        value: formatEur(amount, lang),
        amount,
        // Of fewer than 5 coffees the middle one says little.
        ...(same.length >= 5 && { trend: trend(middle(same) - middle(then), cents) }),
      };
    })
    .sort((a, b) => a.amount - b.amount);
  const wheel: Post = {
    slug: 'origin-prices',
    cadence: 'monthly',
    shape: 'wheel',
    title: t('What coffee costs by origin', 'Koľko stojí káva podľa pôvodu'),
    subtitle: t(`Middle price per 100 g, ${asOf}`, `Stredná cena za 100 g, ${asOf}`) + changes(priceRows, monthDay),
    rows: priceRows,
    caption: caption(
      t('What does coffee cost, country by country? ☕', 'Koľko stojí káva z jednotlivých krajín? ☕'),
      t(
        `The 12 origins Slovak roasters sell most. Half of the coffees cost less than the price shown, half cost more, each at its cheapest pack. As of ${asOf}.`,
        `12 krajín pôvodu, z ktorých majú slovenské pražiarne najviac káv. Polovica káv stojí menej ako uvedená cena, polovica viac, každá v najvýhodnejšom balení. Stav k ${asOf}.`,
      ),
      ...(changes(priceRows, monthDay)
        ? [t('The change compares only coffees that were on sale a month ago too.', 'Zmena porovnáva len kávy, ktoré boli v ponuke už pred mesiacom.')]
        : []),
      t('Does the order surprise you?', 'Prekvapilo vás poradie?'),
    ),
  };

  return [cheapest('filter'), cheapest('espresso'), origins, wheel];
}
