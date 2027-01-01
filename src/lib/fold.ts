// Slovak names carry diacritics (ž, á, ň…) that people often skip when
// typing; fold both sides so "kava" still matches "Žltá Káva Pražiareň".
export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Every typed word is somewhere in `text`, or is a whole word of `brewing`: "káva" is also a part of
// "prekvapkávač", but doesn't mean it. All of them folded.
export const hasWords = (typed: string[], text: string, brewing: string) =>
  typed.every((word) => text.includes(word) || ` ${brewing} `.includes(` ${word} `));

// For the header search and cmdk's `filter`: every typed word has to appear somewhere in the item's
// keywords. Items keep their own order instead of cmdk's fuzzy ranking.
export const matchWords = (_value: string, search: string, keywords: string[] = [], brewing = '') =>
  hasWords(fold(search).split(/\s+/), fold(keywords.join(' ')), fold(brewing)) ? 1 : 0;
