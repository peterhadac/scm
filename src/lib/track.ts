declare global {
  interface Window {
    goatcounter?: { count?: (event?: { path: string; event: true }) => void; get_data?: (event?: object) => Hit };
    // Set by Layout.astro on a page that is being replaced by the one in the chosen language.
    scmLeaving?: boolean;
  }
}

// What GoatCounter's script is about to send: path, referrer, the page's query, and more.
type Hit = { p: string; r: string; q: string };

// The hit without what a visitor typed or filtered by, which our addresses hold. Campaign parameters and other sites' referrers stay.
export function cleanHit<T extends Hit>(hit: T, origin: string): T {
  const query = new URLSearchParams([...new URLSearchParams(hit.q)].filter(([key]) => /^(utm_.+|ref)$/.test(key)));
  return {
    ...hit,
    // An event's name may hold a question mark. A page's path has a query only on the 404 page, which has no canonical link.
    p: hit.p.startsWith('/') ? hit.p.split('?')[0] : hit.p,
    r: hit.r.startsWith(`${origin}/`) ? hit.r.split('?')[0] : hit.r,
    q: query.size ? `?${query}` : '',
  };
}

// Sent to the window by Layout.astro once GoatCounter's script is there and cleans its hits.
export const COUNTER_READY = 'scm:counter-ready';

// Counts an event in GoatCounter, once its script has loaded. Does nothing where it never does, as in local builds.
export function track(path: string) {
  if (window.goatcounter?.count) window.goatcounter.count({ path, event: true });
  else window.addEventListener(COUNTER_READY, () => track(path), { once: true });
}

// The event for a search that found nothing. Null for a text that may be personal: an email or a phone number, however it is spaced.
export function noResultEvent(typed: string): string | null {
  const text = typed.trim().toLowerCase();
  return !text || /@|\d([\s\-\u2010-\u2015\u2212.,_/()[\]+]*\d){5}/.test(text) ? null : `no-result: ${text.slice(0, 40)}`;
}
