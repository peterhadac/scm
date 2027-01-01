// EN/SK translation tables for the coffee table UI chrome and the
// controlled-vocabulary data fields (origin/process/roast_type), and the
// formatting of prices and dates in each language. Scraped proper nouns (coffee `name`, `roaster`) are
// never translated — they link out to the roaster's own untranslated page.
import type { ScrapeStatus } from './mapData';

export type Lang = 'en' | 'sk';

// Slovak nouns decline by count (1 / 2-4 / 0,5+) unlike English's simple
// singular/plural — a shared helper so every counted phrase in the sk table
// below applies the same rule instead of re-deriving it per word.
export function skCount(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n >= 2 && n <= 4) return few;
  return many;
}

// Euro amounts in each locale's own convention: "€3.00" in English,
// "3,00 €" in Slovak.
const EUR_FORMATS: Record<Lang, Intl.NumberFormat> = {
  en: new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' }),
  sk: new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR' }),
};
export function formatEur(amount: number, lang: Lang): string {
  return EUR_FORMATS[lang].format(amount);
}

// "54 days ago" / "pred 54 dňami", "yesterday" / "včera".
export function formatDaysAgo(days: number, lang: Lang): string {
  return new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(-Math.max(0, Math.floor(days)), 'day');
}

// "12 Jul 2026" / "12. 7. 2026": ISO dates from the scraper, shown to people.
export function formatDate(iso: string, lang: Lang): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(lang === 'sk' ? 'sk-SK' : 'en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(d);
}

// Taste words that the coffee table can explain, not filter. Match the beginning
// of a word so the usual Slovak endings and accent-less spelling still work.
export const TASTE_SEARCH_WORDS = [
  'fruity',
  'chocolate',
  'nutty',
  'caramel',
  'floral',
  'sweet',
  'acidic',
  'ovocn',
  'cokolad',
  'orech',
  'karamel',
  'kvetin',
  'sladk',
  'kysl',
] as const;

export function isTasteSearch(query: string): boolean {
  const normalized = query
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return normalized
    .split(/[^a-z0-9]+/)
    .some((word) => TASTE_SEARCH_WORDS.some((taste) => word.startsWith(taste)));
}

export const UI = {
  en: {
    findInList: 'Find in this list',
    quoted: (text: string) => `“${text}”`,
    filters: 'Filters',
    roaster: 'Roaster',
    origin: 'Origin',
    process: 'Process',
    pack: 'Pack',
    anySize: 'Any size',
    loadingCoffees: 'Loading coffees…',
    roast: 'Roast',
    decaf: 'Decaf',
    decafTitle: 'Decaffeinated',
    all: 'All',
    maxPer100g: 'Most you’d pay per 100 g',
    minPer100g: 'Least you’d pay per 100 g',
    noLimit: 'No limit',
    // At least one of the two is set.
    priceRange: (from: string | null, to: string | null) =>
      from && to ? `${from} to ${to} per 100 g` : to ? `Up to ${to} per 100 g` : `From ${from} per 100 g`,
    rulerRange: (from: string, to: string) => `${from} to ${to} per 100 g`,
    rulerOne: (price: string) => `${price} per 100 g`,
    rulerWithin: (range: string, n: number, all: number) => `${range}: ${n} of ${all} coffees`,
    rulerHint: 'Taller bars mean more coffees. Drag to set your price.',
    clear: 'Clear',
    coffee: 'Coffee',
    weight: 'Weight',
    price: 'Price',
    per100g: 'Per 100 g',
    from: 'from',
    updated: 'updated',
    emptyFiltered: 'No coffees match the selected filters.',
    emptyNoData: 'No coffees available right now. Check back soon.',
    processLegendLabel: 'Process:',
    bestValue: 'Lowest price',
    priceUnclear: 'Price unclear',
    priceUnclearTitle: 'This shop lists the same price for several bag sizes, so the price per 100 g is probably wrong.',
    bestValueTitle: 'Lowest price per 100 g',
    bestValueDesc: '= lowest €/100g',
    processColourKey: 'Process colour key',
    staleTitle: (lastSeen: string) => `Price last confirmed over 3 weeks ago (last checked ${lastSeen})`,
    staleAriaLabel: (lastSeen: string) => `Price may be outdated, last confirmed ${lastSeen}`,
    coffeeCount: (n: number) => `${n} coffee${n !== 1 ? 's' : ''}`,
    pages: 'Pages of the table',
    perPage: 'Coffees per page',
    pageRange: (from: number, to: number, total: number) => `${from}–${to} of ${total}`,
    previousPage: 'Previous page',
    nextPage: 'Next page',
    packCount: (n: number) => `${n} pack${n !== 1 ? 's' : ''}`,
    roasterCount: (n: number) => `${n} roaster${n !== 1 ? 's' : ''}`,
    onePerRoaster: 'The cheapest coffee of each roaster',
    showAll: 'Show all',
    allCoffees: 'All coffees',
    showOnePerRoaster: 'Show one per roaster',
    moreFrom: (n: number, roaster: string) => `${n} more coffee${n !== 1 ? 's' : ''} from ${roaster}`,
    packSizeCount: (n: number) => `${n} pack size${n !== 1 ? 's' : ''}`,
    suggestionCount: (n: number) => `${n} suggestion${n !== 1 ? 's' : ''}`,
    roasterScrapeStatus: (status: ScrapeStatus) =>
      ({
        'not-allowed': 'The shop doesn’t allow price tracking',
        planned: 'Price tracking not tried yet; it may come later',
        unrecorded: 'No price tracking; the reason isn’t recorded',
      })[status],
    priceDrop: 'price drop',
    priceDropTitle: (prev: string, date: string) => `Price dropped from ${prev} (${date})`,
    sparklineLabel: (from: string) => `Price history since ${from}`,
    staleAlertBody: (ago: string) =>
      `Prices were last checked ${ago} and may have changed. Check the roaster’s page before you buy.`,
    staleAlertLegend: 'The clock marks prices last checked even earlier.',
    updatedAgo: (ago: string) => `updated ${ago}`,
    emptySearch: (q: string) => `No coffees match “${q}”.`,
    emptySearchAndFilters: 'No coffees match your search and filters.',
    emptyHint: 'Try a shorter search or fewer filters.',
    tasteHint: 'Looking for a taste?',
    tasteHintLink: 'ChatGPT can pick from our lists.',
    activeFilters: 'Active filters',
    filtersDescription: 'Narrow the table by text, pack, roaster, origin, process, roast and price.',
    showResults: (n: number) => `Show ${n} coffee${n !== 1 ? 's' : ''}`,
    removeFilter: (label: string) => `Remove filter: ${label}`,
    opensNewTab: '(opens in a new tab)',
    tableCaption: (column: string, ascending: boolean) =>
      `Coffees in stock at Slovak roasters, sorted by ${column.toLowerCase()}, ${ascending ? 'lowest first' : 'highest first'}.`,
    tipNudge: 'Found a cheaper coffee here? Consider tipping the difference:',
    tipNudgeLink: 'Ko-fi',
    columns: 'Columns',
    actions: 'Actions',
    rowActions: (name: string) => `Actions for ${name}`,
    copyLink: 'Copy link',
    only: (value: string) => `Only ${value}`,
    reportRow: 'Report wrong data',
    findOption: 'Find…',
    noOption: 'Nothing matches.',
    compare: 'Compare',
    compareCue: 'Tick to compare',
    close: 'Close',
    compareRow: (name: string, pack: string) => `Compare ${name}, ${pack}`,
    compareOneMore: 'Tick one more coffee to compare',
    compareChosen: (n: number, max: number) => `${n} of ${max} chosen`,
    compareTitle: 'Side by side',
    compareDescription: 'The coffees you ticked, with the lowest price per 100 g marked.',
    compareAttribute: 'Detail',
    compareRemove: (name: string) => `Remove ${name} from the comparison`,
    compareClear: 'Clear the comparison',
    lowest: 'Lowest',
    priceHistory: 'Price history',
    priceMoved: (from: string, to: string, since: string) => `${from} → ${to} since ${since}`,
    priceSame: (since: string) => `No change seen since ${since}`,
  },
  sk: {
    findInList: 'Hľadať v zozname',
    quoted: (text: string) => `„${text}“`,
    filters: 'Filtre',
    roaster: 'Pražiareň',
    origin: 'Pôvod',
    process: 'Spracovanie',
    pack: 'Balenie',
    anySize: 'Všetky',
    loadingCoffees: 'Načítavame kávy…',
    roast: 'Praženie',
    decaf: 'Bez kofeínu',
    decafTitle: 'Bezkofeínová káva',
    all: 'Všetky',
    maxPer100g: 'Najviac za 100 g',
    minPer100g: 'Najmenej za 100 g',
    noLimit: 'Bez limitu',
    priceRange: (from: string | null, to: string | null) =>
      from && to ? `${from} až ${to} za 100 g` : to ? `Do ${to} za 100 g` : `Od ${from} za 100 g`,
    rulerRange: (from: string, to: string) => `${from} až ${to} za 100 g`,
    rulerOne: (price: string) => `${price} za 100 g`,
    rulerWithin: (range: string, n: number, all: number) => `${range}: ${n} z ${all} káv`,
    rulerHint: 'Vyšší stĺpec znamená viac káv. Jazdcami nastavte cenu.',
    clear: 'Vymazať',
    coffee: 'Káva',
    weight: 'Hmotnosť',
    price: 'Cena',
    per100g: 'Za 100 g',
    from: 'od',
    updated: 'aktualizované',
    emptyFiltered: 'Žiadna káva nezodpovedá zvoleným filtrom.',
    emptyNoData: 'Momentálne nie sú dostupné žiadne kávy. Skúste to neskôr.',
    processLegendLabel: 'Spracovanie:',
    bestValue: 'Najnižšia cena',
    priceUnclear: 'Nejasná cena',
    priceUnclearTitle: 'Obchod uvádza rovnakú cenu pre viacero veľkostí balenia, takže cena za 100 g je pravdepodobne nesprávna.',
    bestValueTitle: 'Najnižšia cena za 100 g',
    bestValueDesc: '= najnižšia €/100 g',
    processColourKey: 'Farebné označenie spracovania',
    staleTitle: (lastSeen: string) => `Cena naposledy overená pred viac ako 3 týždňami (posledná kontrola ${lastSeen})`,
    staleAriaLabel: (lastSeen: string) => `Cena môže byť neaktuálna, posledná kontrola ${lastSeen}`,
    coffeeCount: (n: number) => `${n} ${skCount(n, 'káva', 'kávy', 'káv')}`,
    pages: 'Stránky tabuľky',
    perPage: 'Káv na stránku',
    pageRange: (from: number, to: number, total: number) => `${from}–${to} z ${total}`,
    previousPage: 'Predchádzajúca stránka',
    nextPage: 'Nasledujúca stránka',
    packCount: (n: number) => `${n} ${skCount(n, 'balenie', 'balenia', 'balení')}`,
    roasterCount: (n: number) => `${n} ${skCount(n, 'pražiareň', 'pražiarne', 'pražiarní')}`,
    onePerRoaster: 'Najlacnejšia káva z každej pražiarne',
    showAll: 'Zobraziť všetky',
    allCoffees: 'Všetky kávy',
    showOnePerRoaster: 'Zobraziť jednu z každej pražiarne',
    moreFrom: (n: number, roaster: string) => `${roaster}: ešte ${n} ${skCount(n, 'káva', 'kávy', 'káv')}`,
    packSizeCount: (n: number) => `${n} ${skCount(n, 'veľkosť', 'veľkosti', 'veľkostí')} balenia`,
    suggestionCount: (n: number) => `${n} ${skCount(n, 'návrh', 'návrhy', 'návrhov')}`,
    roasterScrapeStatus: (status: ScrapeStatus) =>
      ({
        'not-allowed': 'Obchod nepovoľuje sledovanie cien',
        planned: 'Sledovanie cien sme zatiaľ neskúšali; môže pribudnúť neskôr',
        unrecorded: 'Bez sledovania cien; dôvod nie je zaznamenaný',
      })[status],
    priceDrop: 'pokles ceny',
    priceDropTitle: (prev: string, date: string) => `Cena klesla, predtým ${prev} (${date})`,
    sparklineLabel: (from: string) => `História ceny od ${from}`,
    staleAlertBody: (ago: string) =>
      `Ceny sme naposledy overili ${ago} a mohli sa zmeniť. Pred nákupom si cenu overte na stránke pražiarne.`,
    staleAlertLegend: 'Hodiny označujú ceny overené ešte skôr.',
    updatedAgo: (ago: string) => `aktualizované ${ago}`,
    emptySearch: (q: string) => `Hľadaniu „${q}“ nezodpovedá žiadna káva.`,
    emptySearchAndFilters: 'Hľadaniu a filtrom nezodpovedá žiadna káva.',
    emptyHint: 'Skúste kratšie hľadanie alebo menej filtrov.',
    tasteHint: 'Hľadáte podľa chuti?',
    tasteHintLink: 'ChatGPT vám vyberie z našich zoznamov.',
    activeFilters: 'Aktívne filtre',
    filtersDescription: 'Zúžte tabuľku podľa textu, balenia, pražiarne, pôvodu, spracovania, praženia a ceny.',
    showResults: (n: number) => `Zobraziť výsledky (${n})`,
    removeFilter: (label: string) => `Odstrániť filter: ${label}`,
    opensNewTab: '(otvorí sa v novej karte)',
    tableCaption: (column: string, ascending: boolean) =>
      `Kávy skladom u slovenských pražiarní, zoradené podľa stĺpca ${column.toLowerCase()}, ${ascending ? 'od najnižšej hodnoty' : 'od najvyššej hodnoty'}.`,
    tipNudge: 'Našli ste tu lacnejšiu kávu? Zvážte, či rozdiel nepošlete ako tip:',
    tipNudgeLink: 'Ko-fi',
    columns: 'Stĺpce',
    actions: 'Možnosti',
    rowActions: (name: string) => `Možnosti pre ${name}`,
    copyLink: 'Kopírovať odkaz',
    only: (value: string) => `Len ${value}`,
    reportRow: 'Nahlásiť nesprávne údaje',
    findOption: 'Nájsť…',
    noOption: 'Nič sme nenašli.',
    compare: 'Porovnať',
    compareCue: 'Označte a porovnajte',
    close: 'Zavrieť',
    compareRow: (name: string, pack: string) => `Porovnať ${name}, ${pack}`,
    compareOneMore: 'Označte ešte jednu kávu',
    compareChosen: (n: number, max: number) => `Vybrané: ${n} z ${max}`,
    compareTitle: 'Vedľa seba',
    compareDescription: 'Označené kávy s vyznačenou najnižšou cenou za 100 g.',
    compareAttribute: 'Údaj',
    compareRemove: (name: string) => `Odobrať ${name} z porovnania`,
    compareClear: 'Zrušiť porovnanie',
    lowest: 'Najnižšia',
    priceHistory: 'Vývoj ceny',
    priceMoved: (from: string, to: string, since: string) => `${from} → ${to} od ${since}`,
    priceSame: (since: string) => `Bez zmeny od ${since}`,
  },
} satisfies Record<Lang, Record<string, string | ((...args: never[]) => string)>>;

// Display labels for controlled-vocabulary fields, keyed by the canonical
// English value stored in data/products.yaml (see "Data" in the root CLAUDE.md).
// These only change the *rendered* text — filtering/sorting keeps comparing
// the stable English key (see CoffeeTable.astro), so switching language
// never changes which rows match a given filter.
// Slovak labels agree with "spracovanie"; the words are the ones Slovak roasters
// use (GLOSSARY.md), so honey and wet-hulled stay untranslated.
export const PROCESS_LABELS: Record<string, Record<Lang, string>> = {
  washed: { en: 'Washed', sk: 'Mokré' },
  natural: { en: 'Natural', sk: 'Naturálne' },
  honey: { en: 'Honey', sk: 'Honey' },
  'wet-hulled': { en: 'Wet-hulled', sk: 'Wet-hulled' },
  anaerobic: { en: 'Anaerobic', sk: 'Anaeróbne' },
  'carbonic-maceration': { en: 'Carbonic maceration', sk: 'Karbonická macerácia' },
  other: { en: 'Other', sk: 'Iné' },
};

// What people type in the table's search for a process or a decaf, in either
// language; matched without diacritics, on both language versions.
export const SEARCH_WORDS: Record<string, string> = {
  washed: 'washed mokré premytá premyté umytá',
  natural: 'natural naturálna naturálne suché',
  honey: 'honey',
  anaerobic: 'anaerobic anaeróbna anaeróbne',
  'carbonic-maceration': 'carbonic maceration karbonická macerácia',
  'wet-hulled': 'wet-hulled',
  decaf: 'decaf bez kofeínu bezkofeínová bezkofeínové',
};

// The same for a roast: the ways to brew it that our guide names (choosing.mdx).
// The header search knows them too. Both match them only as whole words.
export const BREWING_WORDS: Record<string, string> = {
  filter: 'V60 Aeropress French press filter machine prekvapkávač',
  espresso: 'moka pot moka kanvička espresso machine kávovar',
  nespresso: 'capsules kapsuly kapsule',
};

export const ROAST_TYPE_LABELS: Record<string, Record<Lang, string>> = {
  filter: { en: 'Filter', sk: 'Filter' },
  espresso: { en: 'Espresso', sk: 'Espresso' },
  // "Nespresso" is a brand/format name and "drip bag" the borrowed term
  // Slovak roasters themselves use — neither gets a translated label.
  nespresso: { en: 'Nespresso', sk: 'Nespresso' },
  'drip-bag': { en: 'Drip bag', sk: 'Drip bag' },
  // ROAST_NOT_STATED in coffees.ts: the shop doesn't say, and we never guess.
  'not-stated': { en: 'Roast not stated', sk: 'Praženie neuvedené' },
};

// The Pack filter's choices, smallest first; packSize() in coffeeTable.ts has their edges.
export const PACK_SIZE_LABELS: Record<string, Record<Lang, string>> = {
  '250': { en: 'up to 250 g', sk: 'do 250 g' },
  '500': { en: '251–500 g', sk: '251 – 500 g' },
  '1000': { en: '501 g–1 kg', sk: '501 g – 1 kg' },
  'over-1000': { en: 'over 1 kg', sk: 'nad 1 kg' },
};

// Proper-cased Slovak display names for data/coffee_origins.yaml's canonical
// English keys (that file's own Slovak entries are lowercase parsing
// aliases, not display-cased names, so they aren't reused directly here).
// "Blend" is the origin of a coffee from several countries, not a country from
// coffee_origins.yaml (docs/adr/0004-blends-and-both-roasts.md).
export const ORIGIN_LABELS: Record<string, Record<Lang, string>> = {
  Ethiopia: { en: 'Ethiopia', sk: 'Etiópia' },
  Brazil: { en: 'Brazil', sk: 'Brazília' },
  Colombia: { en: 'Colombia', sk: 'Kolumbia' },
  Kenya: { en: 'Kenya', sk: 'Keňa' },
  Guatemala: { en: 'Guatemala', sk: 'Guatemala' },
  Rwanda: { en: 'Rwanda', sk: 'Rwanda' },
  Burundi: { en: 'Burundi', sk: 'Burundi' },
  Honduras: { en: 'Honduras', sk: 'Honduras' },
  Peru: { en: 'Peru', sk: 'Peru' },
  Mexico: { en: 'Mexico', sk: 'Mexiko' },
  Nicaragua: { en: 'Nicaragua', sk: 'Nikaragua' },
  'Costa Rica': { en: 'Costa Rica', sk: 'Kostarika' },
  Panama: { en: 'Panama', sk: 'Panama' },
  'El Salvador': { en: 'El Salvador', sk: 'Salvádor' },
  Bolivia: { en: 'Bolivia', sk: 'Bolívia' },
  Ecuador: { en: 'Ecuador', sk: 'Ekvádor' },
  Vietnam: { en: 'Vietnam', sk: 'Vietnam' },
  Indonesia: { en: 'Indonesia', sk: 'Indonézia' },
  India: { en: 'India', sk: 'India' },
  Yemen: { en: 'Yemen', sk: 'Jemen' },
  China: { en: 'China', sk: 'Čína' },
  Tanzania: { en: 'Tanzania', sk: 'Tanzánia' },
  Uganda: { en: 'Uganda', sk: 'Uganda' },
  Malawi: { en: 'Malawi', sk: 'Malawi' },
  Zambia: { en: 'Zambia', sk: 'Zambia' },
  'Papua New Guinea': { en: 'Papua New Guinea', sk: 'Papua Nová Guinea' },
  'South Africa': { en: 'South Africa', sk: 'Južná Afrika' },
  'Democratic Republic of the Congo': { en: 'Democratic Republic of the Congo', sk: 'Konžská demokratická republika' },
  'Ivory Coast': { en: 'Ivory Coast', sk: 'Pobrežie Slonoviny' },
  'Dominican Republic': { en: 'Dominican Republic', sk: 'Dominikánska republika' },
  Jamaica: { en: 'Jamaica', sk: 'Jamajka' },
  Cuba: { en: 'Cuba', sk: 'Kuba' },
  Haiti: { en: 'Haiti', sk: 'Haiti' },
  Philippines: { en: 'Philippines', sk: 'Filipíny' },
  Thailand: { en: 'Thailand', sk: 'Thajsko' },
  Myanmar: { en: 'Myanmar', sk: 'Mjanmarsko' },
  Laos: { en: 'Laos', sk: 'Laos' },
  Australia: { en: 'Australia', sk: 'Austrália' },
  'Timor-Leste': { en: 'Timor-Leste', sk: 'Východný Timor' },
  Nepal: { en: 'Nepal', sk: 'Nepál' },
  Zimbabwe: { en: 'Zimbabwe', sk: 'Zimbabwe' },
  Venezuela: { en: 'Venezuela', sk: 'Venezuela' },
  'Puerto Rico': { en: 'Puerto Rico', sk: 'Portoriko' },
  Hawaii: { en: 'Hawaii', sk: 'Havaj' },
  Blend: { en: 'Blend', sk: 'Zmes' },
};

// "From" a country in English, for "Coffee from the Philippines". Labels stay without the article.
const WITH_ARTICLE = ['Democratic Republic of the Congo', 'Dominican Republic', 'Philippines'];
export function fromOriginEn(origin: string): string {
  return `from ${WITH_ARTICLE.includes(origin) ? 'the ' : ''}${localizedOrigin(origin, 'en')}`;
}

// "From" each country in Slovak, for "Káva z Etiópie". A blend has no country.
export const FROM_ORIGIN_SK: Record<string, string> = {
  Ethiopia: 'z Etiópie',
  Brazil: 'z Brazílie',
  Colombia: 'z Kolumbie',
  Kenya: 'z Kene',
  Guatemala: 'z Guatemaly',
  Rwanda: 'z Rwandy',
  Burundi: 'z Burundi',
  Honduras: 'z Hondurasu',
  Peru: 'z Peru',
  Mexico: 'z Mexika',
  Nicaragua: 'z Nikaraguy',
  'Costa Rica': 'z Kostariky',
  Panama: 'z Panamy',
  'El Salvador': 'zo Salvádora',
  Bolivia: 'z Bolívie',
  Ecuador: 'z Ekvádora',
  Vietnam: 'z Vietnamu',
  Indonesia: 'z Indonézie',
  India: 'z Indie',
  Yemen: 'z Jemenu',
  China: 'z Číny',
  Tanzania: 'z Tanzánie',
  Uganda: 'z Ugandy',
  Malawi: 'z Malawi',
  Zambia: 'zo Zambie',
  'Papua New Guinea': 'z Papuy Novej Guiney',
  'South Africa': 'z Južnej Afriky',
  'Democratic Republic of the Congo': 'z Konžskej demokratickej republiky',
  'Ivory Coast': 'z Pobrežia Slonoviny',
  'Dominican Republic': 'z Dominikánskej republiky',
  Jamaica: 'z Jamajky',
  Cuba: 'z Kuby',
  Haiti: 'z Haiti',
  Philippines: 'z Filipín',
  Thailand: 'z Thajska',
  Myanmar: 'z Mjanmarska',
  Laos: 'z Laosu',
  Australia: 'z Austrálie',
  'Timor-Leste': 'z Východného Timoru',
  Nepal: 'z Nepálu',
  Zimbabwe: 'zo Zimbabwe',
  Venezuela: 'z Venezuely',
  'Puerto Rico': 'z Portorika',
  Hawaii: 'z Havaja',
};

export function localizedOrigin(origin: string | null | undefined, lang: Lang): string | null {
  if (!origin) return null;
  return ORIGIN_LABELS[origin]?.[lang] ?? origin;
}

export function localizedProcess(process: string | null | undefined, lang: Lang): string | null {
  if (!process) return null;
  return PROCESS_LABELS[process]?.[lang] ?? process;
}

export function localizedStockStatus(status: string | null | undefined, lang: Lang): string | null {
  if (!status) return null;
  const labels: Record<string, Record<Lang, string>> = {
    'in-stock': { en: 'In stock', sk: 'Skladom' },
    'out-of-stock': { en: 'Out of stock', sk: 'Vypredané' },
    'pre-order': { en: 'Pre-order', sk: 'Predobjednávka' },
  };
  return labels[status]?.[lang] ?? status;
}

export function localizedRoastType(roastType: string | null | undefined, lang: Lang): string | null {
  if (!roastType) return null;
  return ROAST_TYPE_LABELS[roastType]?.[lang] ?? roastType;
}
