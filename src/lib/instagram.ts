// What the Instagram posts say (drawn by `pnpm instagram`): rankings of what the
// catalogue knows, prices and counts. We have no ratings, so no post claims a "best".
import fs from 'node:fs';
import { load } from 'js-yaml';
import { coffeesByPrice, flattenProducts, isBag, per100g, type CoffeeRow } from './coffees';
import { daysSince } from './coffeeTable';
import { formatDate, formatEur, localizedOrigin, type Lang } from './i18n';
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
  // Its paragraphs, the last one a question. captionFor() makes the whole text.
  caption: string[];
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

const lastRead = (rows: CoffeeRow[]) => rows.map((r) => r.last_seen).sort().at(-1) ?? '';
const daysBefore = (day: string, days: number) => new Date(Date.parse(day) - days * 86_400_000).toISOString().slice(0, 10);

// The day a post compares itself with, or null when that is too long ago to compare.
export function trendDay(cadence: Post['cadence']): string | null {
  const latest = lastRead(flattenProducts());
  const day = latest && daysBefore(latest, DAYS[cadence]);
  return day >= COMPARABLE_FROM ? day : null;
}

// The catalogue on one day, such as a post's trendDay().
export interface Past {
  rows: CoffeeRow[];
  // Pages stored but not readable as a coffee. One readable on only one of two days was read
  // better or worse: it neither came nor went.
  unread: Set<string>;
}
export function readPast(): Past {
  const products = load(fs.readFileSync('data/products.yaml', 'utf8')) as Record<string, { url: string; status: string }[]>;
  const unread = Object.values(products).flat().filter((e) => e.status !== 'ok').map((e) => e.url);
  return { rows: flattenProducts(), unread: new Set(unread) };
}

const trend = (change: number, format: (n: number) => string) => {
  const size = format(Math.abs(change));
  return size === format(0) ? '=' : `${change > 0 ? '▲' : '▼'} ${size}`;
};

// Several coffees sold together: "SET Výberových káv", "Spoznaj 5 káv na zalievanú".
const isSet = (c: CoffeeRow) => /(^|\s)(set|sada|balíče?k|krabička|(tasting|four|six) pack)(\s|$)|\d+ káv[ay]?(\s|$)|^\d+ ?x.* kávy(\s|$)/i.test(c.name);

// Shops sell some blends for filter too that are made for espresso or milk: "CAPPUCCINO BLEND", or
// "65/35" for arabica and robusta ("17/18" is a bean size). The data doesn't hold the robusta, so only
// the name can tell.
const isMilkBlend = (c: CoffeeRow) => {
  const share = c.name.match(/(?<!\d)(\d\d) ?[/:] ?(\d\d)(?!\d)/);
  return /cappuccin|robust/i.test(c.name) || (share !== null && Number(share[1]) + Number(share[2]) === 100);
};

const TAGS = '#vyberovakava #kava #slovenskepraziarne #specialtycoffee #slovakia #coffeelovers';

// One caption for pictures posted together: what they share is said once, and one question ends it.
export function captionFor(posts: Post[], lang: Lang, host: string): string {
  const said = posts.flatMap((p) => p.caption.slice(0, -1));
  const more = lang === 'sk' ? `Všetky kávy a ceny: ${host}/sk` : `Every coffee and price: ${host}`;
  return [...new Set(said), posts.at(-1)!.caption.at(-1), more, TAGS].join('\n\n') + '\n';
}

export function buildPosts(lang: Lang, now = Date.now(), past: Partial<Record<Post['cadence'], Past>> = {}): Post[] {
  const t = (en: string, sk: string) => (lang === 'sk' ? sk : en);
  // A price nobody has confirmed for three weeks doesn't go in a picture that can't be corrected.
  const fresh = coffeesByPrice().filter((c) => isBag(c) && daysSince(c.last_seen, now) <= 21);
  if (!fresh.length) throw new Error('No coffee was read in the last 21 days: update data/ first.');
  const latest = lastRead(fresh);
  const asOf = formatDate(latest, lang);

  const history = loadPriceHistory();
  const days = { weekly: trendDay('weekly'), monthly: trendDay('monthly') };
  const listedOn = {
    weekly: past.weekly && new Set(past.weekly.rows.map((r) => r.url)),
    monthly: past.monthly && new Set(past.monthly.rows.map((r) => r.url)),
  };
  // The price history doesn't say when a coffee was off sale, so it must have been listed that day.
  const per100gOn = (c: CoffeeRow, cadence: Post['cadence']) => {
    const day = listedOn[cadence]?.has(c.url) && days[cadence];
    const price = day && seriesFor(history, c).filter((p) => p.date <= day).at(-1)?.price;
    return price ? (price / c.weight_g) * 100 : null;
  };
  const cents = (n: number) => n.toLocaleString(lang === 'sk' ? 'sk-SK' : 'en-IE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const { weekly: weekAgo, monthly: monthDay } = days;
  // Said only on a post that shows some trend.
  const changes = (rows: PostRow[], day: string | null) =>
    day && rows.some((r) => r.trend) ? t(`, change since ${formatDate(day, lang)}`, `, zmena od ${formatDate(day, lang)}`) : '';

  // One coffee per roaster, or the few cheapest shops would fill the list.
  const cheapest = (roast: 'filter' | 'espresso'): Post => {
    // Only prices read since the last post: an older one can't be called unchanged.
    const thisWeek = fresh.filter((c) => c.last_seen > daysBefore(latest, DAYS.weekly));
    const rows = firstPer(thisWeek.filter((c) => c.roast_type === roast && !isSet(c) && !(roast === 'filter' && isMilkBlend(c))), (c) => c.roaster)
      .slice(0, 20)
      .map((c: CoffeeRow): PostRow => {
        const before = per100gOn(c, 'weekly');
        return {
          origin: c.origin,
          name: c.name,
          detail: `${c.roaster}, ${weight(c.weight_g, lang)}`,
          value: formatEur(per100g(c), lang),
          amount: per100g(c),
          ...(before && { trend: trend(per100g(c) - before, cents) }),
        };
      });
    const title =
      rows.length < 5
        ? t(`Cheapest ${roast} coffees`, `Najlacnejšie kávy na ${roast}`)
        : t(`${rows.length} cheapest ${roast} coffees`, `${rows.length} najlacnejších káv na ${roast}`);
    return {
      slug: `cheapest-${roast}`,
      cadence: 'weekly',
      shape: 'list',
      title,
      subtitle:
        t(`Price per 100 g, one per roaster, ${asOf}`, `Cena za 100 g, jedna z pražiarne, ${asOf}`) + changes(rows, weekAgo),
      rows,
      caption: [
        t(`${title} from Slovak roasters ☕`, `${title} zo slovenských pražiarní ☕`),
        t(
          `We compared the price per 100 g and took each roaster's cheapest coffee, at its cheapest pack. Prices as of ${asOf}.`,
          `Porovnali sme cenu za 100 g a z každej pražiarne vybrali najlacnejšiu kávu v najvýhodnejšom balení. Ceny k ${asOf}.`,
        ),
        roast === 'filter'
          ? t('We left out sets, and coffees whose name gives a share of robusta or says cappuccino.', 'Vynechali sme sady a kávy, ktoré majú v názve podiel robusty alebo cappuccino.')
          : t('We left out sets of several coffees.', 'Sady viacerých káv sme vynechali.'),
        t('Which one have you tried?', 'Ktorú z nich ste už pili?'),
      ],
    };
  };

  const onSale = (rows: CoffeeRow[], day: number) => rows.filter((r) => daysSince(r.last_seen, day) <= 21);
  const current = onSale(flattenProducts(), now);
  const count = (rows: CoffeeRow[], origin: string) => new Set(rows.filter((r) => r.origin === origin).map((r) => r.url)).size;
  const countries = [...new Set(current.map((r) => r.origin))]
    .filter((origin) => origin !== 'Blend')
    .map((origin) => ({ origin, coffeeCount: count(current, origin) }))
    .sort((a, b) => b.coffeeCount - a.coffeeCount || a.origin.localeCompare(b.origin));
  // Countries tied with the first one left out are left out too.
  const top = countries.slice(0, 30).filter((o) => o.coffeeCount > (countries[30]?.coffeeCount ?? 0));
  // Only at roasters read both then and now: a newly added one isn't new coffee on the market.
  const before = monthDay && past.monthly ? onSale(past.monthly.rows, Date.parse(monthDay)) : [];
  const [readThen, readNow] = [before, current].map((rows) => new Set(rows.map((r) => r.roaster)));
  const { unread } = readPast();
  const then = before.filter((r) => readNow.has(r.roaster) && !unread.has(r.url));
  const comparable = current.filter((r) => readThen.has(r.roaster) && !past.monthly?.unread.has(r.url));
  const originRows = top.map(
    (o): PostRow => ({
      origin: o.origin,
      name: localizedOrigin(o.origin, lang)!,
      value: String(o.coffeeCount),
      amount: o.coffeeCount,
      ...(then.length && { trend: trend(count(comparable, o.origin) - count(then, o.origin), String) }),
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
    caption: [
      t('Where does the coffee from Slovak roasters come from? 🌍', 'Odkiaľ pochádza káva zo slovenských pražiarní? 🌍'),
      t(
        `The number of single origins on sale from each country, blends not counted. As of ${asOf}.`,
        `Počet jednodruhových káv v ponuke podľa krajiny pôvodu, zmesi nerátame. Stav k ${asOf}.`,
      ),
      ...(top.length < countries.length
        ? [t('Countries with the fewest coffees are not in the picture.', 'Krajiny s najmenším počtom káv na obrázku nie sú.')]
        : []),
      ...(changes(originRows, monthDay)
        ? [t('The change counts only roasters we already followed a month ago.', 'Zmenu počítame len v pražiarňach, ktoré sme sledovali už pred mesiacom.')]
        : []),
      t('Which country is your favourite?', 'Ktorá krajina je vaša obľúbená?'),
    ],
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
      const then = coffees.flatMap((c) => per100gOn(c, 'monthly') ?? []);
      const same = coffees.filter((c) => per100gOn(c, 'monthly')).map(per100g);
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
    caption: [
      t('What does coffee cost, country by country? ☕', 'Koľko stojí káva z jednotlivých krajín? ☕'),
      t(
        `The 12 origins Slovak roasters sell most. Half of the coffees cost less than the price shown, half cost more, each at its cheapest pack. As of ${asOf}.`,
        `12 krajín pôvodu, z ktorých majú slovenské pražiarne najviac káv. Polovica káv stojí menej ako uvedená cena, polovica viac, každá v najvýhodnejšom balení. Stav k ${asOf}.`,
      ),
      ...(changes(priceRows, monthDay)
        ? [t('The change compares only coffees that were on sale a month ago too.', 'Zmena porovnáva len kávy, ktoré boli v ponuke už pred mesiacom.')]
        : []),
      t('Does the order surprise you?', 'Prekvapilo vás poradie?'),
    ],
  };

  return [cheapest('filter'), cheapest('espresso'), origins, wheel];
}
