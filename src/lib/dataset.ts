import { flattenProducts } from './coffees';
import type { Lang } from './i18n';

const DESCRIPTION: Record<Lang, string> = {
  en: 'Coffees sold by Slovak roasters, read from their online shops: name, roaster, origin, process, roast type, pack sizes and prices in euros, each with the date it was last confirmed.',
  sk: 'Kávy slovenských pražiarní načítané z ich e-shopov: názov, pražiareň, pôvod, spracovanie, typ praženia, veľkosti balení a ceny v eurách, každá s dátumom posledného overenia.',
};

// coffees.json as a schema.org Dataset, for the "About the data" page. It names
// no licence, because the data has none (LICENSE covers the code only).
export function coffeesDataset(lang: Lang, site: URL | undefined) {
  const root = new URL(`${import.meta.env.BASE_URL.replace(/\/$/, '')}/`, site);
  return {
    '@type': 'Dataset',
    name: 'Slovak Coffee Map',
    description: DESCRIPTION[lang],
    url: new URL(`${lang === 'sk' ? 'sk/' : ''}about-data/`, root).href,
    creator: { '@type': 'Organization', name: 'Slovak Coffee Map', url: root.href },
    isAccessibleForFree: true,
    spatialCoverage: 'Slovakia',
    dateModified: flattenProducts().reduce((max, r) => (r.last_seen > max ? r.last_seen : max), ''),
    distribution: {
      '@type': 'DataDownload',
      encodingFormat: 'application/json',
      contentUrl: new URL('coffees.json', root).href,
    },
  };
}
