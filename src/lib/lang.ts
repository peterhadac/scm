// Reads a page's language from its address and rewrites paths between the
// languages. Every page has a 1:1 /sk/ mirror at the same path suffix, so the URL prefix
// alone is enough — no routing integration needed.
import type { Lang } from './i18n';

// `base` is the site's base path without its trailing slash, or empty at the
// domain root.
export function langFromPath(pathname: string, base: string): Lang {
  const rest = pathname.startsWith(base) ? pathname.slice(base.length) : pathname;
  return rest === '/sk' || rest.startsWith('/sk/') ? 'sk' : 'en';
}

// Strips a leading /sk (if present) so the remainder can be re-prefixed for
// the other locale, e.g. localePath('/coffees/', 'sk') -> '/sk/coffees/'.
export function localePath(path: string, lang: Lang): string {
  const withoutSk = path === '/sk' || path.startsWith('/sk/') ? path.slice(3) || '/' : path;
  return lang === 'sk' ? `/sk${withoutSk === '/' ? '/' : withoutSk}` : withoutSk;
}
