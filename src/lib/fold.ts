// Slovak names carry diacritics (ž, á, ň…) that people often skip when
// typing; fold both sides so "kava" still matches "Žltá Káva Pražiareň".
export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// For the table, the header search and cmdk's `filter`: every typed word has to appear somewhere in the item's
// keywords. Items keep their own order instead of cmdk's fuzzy ranking.
export const matchWords = (_value: string, search: string, keywords: string[] = []) => {
  const text = fold(keywords.join(' '));
  return fold(search).split(/\s+/).every((word) => text.includes(word)) ? 1 : 0;
};
