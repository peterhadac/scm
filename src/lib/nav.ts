import type { Lang } from './i18n';

// Nav data mirroring the Starlight sidebar in astro.config.mjs (issue #121).
// Kept here so both the old Starlight sidebar and the new Layout.astro nav
// can eventually read from one source; for now only Layout.astro uses it.
export interface NavLink {
  en: string;
  sk: string;
  href: string;
}

export interface NavGroup {
  en: string;
  sk: string;
  // The group's own page, for the breadcrumb.
  href: string;
  items: NavLink[];
}

export type NavEntry = NavLink | NavGroup;

export function isNavGroup(entry: NavEntry): entry is NavGroup {
  return 'items' in entry;
}

export const NAV: NavEntry[] = [
  { en: 'This week', sk: 'Tento týždeň', href: '/this-week/' },
  { en: 'AI Coffee Picker', sk: 'AI výber kávy', href: '/ai-coffee/' },
  { en: 'Roaster map', sk: 'Mapa pražiarní', href: '/map/' },
  {
    en: 'Roasted coffee',
    sk: 'Pražená káva',
    href: '/coffees/',
    items: [
      { en: 'All', sk: 'Všetky', href: '/coffees/' },
      { en: 'Filter coffees', sk: 'Kávy na filter', href: '/coffees/filter/' },
      { en: 'Espresso coffees', sk: 'Kávy na espresso', href: '/coffees/espresso/' },
      { en: 'Blends', sk: 'Zmesi', href: '/coffees/blends/' },
      { en: 'Nespresso capsules', sk: 'Kapsuly pre Nespresso', href: '/coffees/nespresso/' },
      { en: 'Drip bags', sk: 'Drip bagy', href: '/coffees/drip-bags/' },
      { en: 'Decaf', sk: 'Bezkofeínové kávy', href: '/coffees/decaf/' },
      { en: 'By origin', sk: 'Podľa pôvodu', href: '/origins/' },
    ],
  },
  {
    en: 'Drinks',
    sk: 'Nápoje',
    href: '/drinks/',
    items: [
      { en: 'Overview', sk: 'Prehľad', href: '/drinks/' },
      { en: 'Espresso Cube Tonic', sk: 'Espresso Cube Tonic', href: '/drinks/espresso-cube-tonic/' },
      { en: 'Espresso Cube Cappuccino', sk: 'Espresso Cube Cappuccino', href: '/drinks/espresso-cube-cappuccino/' },
      { en: 'Filterccino', sk: 'Filterccino', href: '/drinks/filterccino/' },
      { en: 'Filter Ice Cappuccino', sk: 'Filter Ice Cappuccino', href: '/drinks/filter-ice-cappuccino/' },
      { en: 'French Press', sk: 'French Press', href: '/drinks/french-press/' },
    ],
  },
  {
    en: 'Brew Methods',
    sk: 'Spôsoby prípravy',
    href: '/brew-methods/',
    items: [
      { en: 'Overview', sk: 'Prehľad', href: '/brew-methods/' },
      { en: 'Find a V60 recipe', sk: 'Nájsť recept na V60', href: '/filter-recipe/' },
      { en: 'V60', sk: 'V60', href: '/brew-methods/v60/' },
      { en: 'Aeropress', sk: 'Aeropress', href: '/brew-methods/aeropress/' },
      { en: 'French Press', sk: 'French Press', href: '/brew-methods/french-press/' },
      { en: 'Cold Brew', sk: 'Cold brew', href: '/brew-methods/cold-brew/' },
    ],
  },
  {
    en: 'Knowledge base',
    sk: 'Všetko o káve',
    href: '/knowledge/',
    // In the order coffee takes from the plant to the cup. Each guide is
    // content/docs/(sk/)knowledge/<slug>.mdx.
    items: [
      { en: 'Overview', sk: 'Prehľad', href: '/knowledge/' },
      { en: 'The plant', sk: 'Kávovník', href: '/knowledge/plant/' },
      { en: 'Processing', sk: 'Spracovanie', href: '/knowledge/processing/' },
      { en: 'Roasting', sk: 'Praženie', href: '/knowledge/roasting/' },
      { en: 'Choosing a coffee', sk: 'Ako vybrať kávu', href: '/knowledge/choosing/' },
      { en: 'Freshness and storage', sk: 'Čerstvosť a skladovanie', href: '/knowledge/freshness/' },
      { en: 'Brewing basics', sk: 'Základy prípravy', href: '/knowledge/brewing/' },
      { en: 'Water', sk: 'Voda', href: '/knowledge/water/' },
      { en: 'Espresso', sk: 'Espresso', href: '/knowledge/espresso/' },
      { en: 'Caffeine and decaf', sk: 'Kofeín a káva bez kofeínu', href: '/knowledge/caffeine/' },
    ],
  },
  { en: 'About the data', sk: 'O dátach', href: '/about-data/' },
];

// The knowledge base's guides, in reading order.
export const GUIDES = NAV.filter(isNavGroup)
  .find((group) => group.href === '/knowledge/')!
  .items.filter((item) => item.href !== '/knowledge/')
  .map((item) => ({ ...item, slug: item.href.split('/')[2] }));

export interface Crumb {
  label: string;
  href?: string;
}

// The trail to a page, below Home. `path` has neither the base nor /sk.
// A page the nav doesn't list (one origin, the stats) ends in its own title.
export function breadcrumbs(path: string, lang: Lang, title: string): Crumb[] {
  for (const entry of NAV) {
    if (!isNavGroup(entry)) {
      if (entry.href === path) return [{ label: entry[lang] }];
      continue;
    }
    const group = { label: entry[lang], href: entry.href };
    if (entry.href === path) return [group];
    const item = entry.items.find((i) => i.href === path);
    if (item) return [group, { label: item[lang] }];
    const parent = entry.items.find((i) => i.href !== entry.href && path.startsWith(i.href));
    if (parent) return [group, { label: parent[lang], href: parent.href }, { label: title }];
  }
  return [{ label: title }];
}
