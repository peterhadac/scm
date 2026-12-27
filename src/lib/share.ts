// The share images (public/share/, drawn by `pnpm share-images`): the words on
// each, per kind of page. No prices or counts, which would go out of date.
import type { Lang } from './i18n';

// The big plate, then the two smaller ones below it, pointing left and right.
// The homepage's card is its hero, with the two lines of its headline.
type Card = [title: string, ...ways: string[]];

export const SHARE_CARDS = {
  home: {
    en: ['Slovak coffee,', 'priced per 100 g'],
    sk: ['Slovenská káva', 'v cenách za 100 g'],
  },
  coffees: {
    en: ['Price per 100 g', 'Filter', 'Espresso'],
    sk: ['Cena za 100 g', 'Filter', 'Espresso'],
  },
  origins: {
    en: ['Coffee by origin', 'Colombia', 'Ethiopia'],
    sk: ['Káva podľa pôvodu', 'Kolumbia', 'Etiópia'],
  },
  roasters: {
    en: ['Slovak roasters', 'Every coffee', 'Price history'],
    sk: ['Slovenské pražiarne', 'Každá káva', 'Vývoj ceny'],
  },
  drinks: {
    en: ['Coffee drinks', 'Filterccino', 'Espresso Cube Tonic'],
    sk: ['Kávové nápoje', 'Filterccino', 'Espresso Cube Tonic'],
  },
  'brew-methods': {
    en: ['Brew methods', 'V60', 'Aeropress'],
    sk: ['Spôsoby prípravy', 'V60', 'Aeropress'],
  },
  map: {
    en: ['Roaster map', 'Bratislava', 'Košice'],
    sk: ['Mapa pražiarní', 'Bratislava', 'Košice'],
  },
  'this-week': {
    en: ['This week', 'Dearer', 'Cheaper'],
    sk: ['Tento týždeň', 'Zdražené', 'Zlacnené'],
  },
  'ai-coffee': {
    en: ['AI Coffee Picker', 'Fruity, for a V60', 'Under €10'],
    sk: ['AI výber kávy', 'Ovocné do V60', 'Do 10 €'],
  },
} satisfies Record<string, Record<Lang, Card>>;

type CardName = keyof typeof SHARE_CARDS;

// `path` has neither the base nor /sk. A page below /coffees/ shows that card;
// a kind of page without its own shows the homepage's.
export function shareCard(path: string, lang: Lang) {
  const kind = path.split('/')[1].replace('filter-recipe', 'brew-methods');
  const name = (Object.hasOwn(SHARE_CARDS, kind) ? kind : 'home') as CardName;
  return { file: `/share/${name}-${lang}.png`, alt: SHARE_CARDS[name][lang].join(name === 'home' ? ' ' : ', ') };
}
