declare global {
  interface Window {
    goatcounter?: { count?: (event: { path: string; event: true }) => void };
  }
}

// Counts an event in GoatCounter. Does nothing where its script is missing, as in local builds.
export function track(path: string) {
  window.goatcounter?.count?.({ path, event: true });
}

// The event for a search that found nothing. Null for a text that may be personal: an email or a phone number, however it is spaced.
export function noResultEvent(typed: string): string | null {
  const text = typed.trim().toLowerCase();
  return !text || /@|\d([\s\-\u2010-\u2015\u2212.,_/()[\]+]*\d){5}/.test(text) ? null : `no-result: ${text.slice(0, 40)}`;
}
