import { NO_FILTERS, searchFromView } from './coffeeTable';
import type { Lang } from './i18n';

// The coffee table with only this roaster's coffees. Not in coffeeTable.ts,
// because the unit tests can't load import.meta.
export const roasterCoffeesHref = (roaster: string, lang: Lang) =>
  `${import.meta.env.BASE_URL.replace(/\/$/, '')}${lang === 'sk' ? '/sk' : ''}/coffees/${searchFromView({ query: '', filters: { ...NO_FILTERS, roaster: [roaster] }, floor: null, limit: null, all: false })}`;
