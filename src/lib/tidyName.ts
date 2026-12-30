// Shops shout: "Káva KOLUMBIA", "PERU AMAZONAS". Only the capitals change, so a
// name stays the roaster's own. Codes such as AA, SHG or DP keep theirs: a
// short word is a word only when it is listed here.
const SHORT = new Set('ANA BAR BIO BOA CUP DI DOG DUO DVA EL GO LA LAS LOS LOT MAN MIX NA NAJ NEW PRE RAZ RED REP RIO RUM SET THE ŽE'.split(' '));
const CODES = new Set(['ASOMUJER', 'IAPAR', 'TOKY', 'YCFCU']);

export const tidyName = (name: string) =>
  name.replace(/(?<![\p{L}\p{N}])\p{Lu}{2,}(?![\p{L}\p{N}])/gu, (word) =>
    CODES.has(word) || (word.length < 4 && !SHORT.has(word)) ? word : word[0] + word.slice(1).toLowerCase(),
  );
