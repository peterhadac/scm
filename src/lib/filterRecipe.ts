// The filter recipe finder: three choices in, one V60-style recipe out.
// Directions (hotter, coarser, bigger first pour) come from the guides in
// SOURCES; the step sizes between them are our own round numbers. Every
// change keeps the choice that caused it, so the page can say why.
import type { Lang } from './i18n';
import type { BrewTimes } from './recipes';

export const TASTES = ['bright', 'sweet', 'full'] as const;
export const ROASTS = ['light', 'medium', 'dark'] as const;
export const PROCESSES = ['washed', 'honey', 'natural', 'anaerobic'] as const;

export interface Choice {
  taste: (typeof TASTES)[number];
  roast: (typeof ROASTS)[number];
  process: (typeof PROCESSES)[number];
}

export const COFFEE_G = 15;
// Grind in microns of burr travel, on the Comandante C40's scale (30 µm a
// click). Grinders don't share a zero: a Timemore Whirly (25 µm a click)
// reads higher for the same V60 grind, so only the steps carry over.
export const START_MICRONS = 720;
export const C40_CLICK_MICRONS = 30;

// Kettle temperature. Kasuya: 93/88/83; Kaffeemacher: up to 98 light, 92-94
// in general, 88-92 dark.
export const ROAST_TEMP = { light: 95, medium: 92, dark: 88 };
// Naturals 96 → 92 (The Roasters Pack); experimental lots 88-93 (Perfect
// Daily Grind). Honey sits between washed and natural.
export const PROCESS_TEMP = { washed: 0, honey: -1, natural: -3, anaerobic: -4 };

export const ROAST_MICRONS = { light: -60, medium: 0, dark: 60 };
export const TASTE_MICRONS = { bright: 60, sweet: 0, full: -60 };
export const PROCESS_MICRONS = { washed: 0, honey: 0, natural: 30, anaerobic: 30 };

// 60 g/l up to Kasuya's 1:15.
const WATER_G = { bright: 250, sweet: 240, full: 225 };
// Kasuya's 4:6: a smaller first pour is sweeter, a bigger one brighter, and
// more pours in the last 60 % make it stronger (one fewer for dark roasts).
const FIRST_POUR = { bright: 0.6, sweet: 0.42, full: 0.5 };
const LATE_POURS = { bright: 1, sweet: 2, full: 3 };
const POUR_EVERY_S = 45;

export function filterRecipe({ taste, roast, process }: Choice) {
  const water = WATER_G[taste];
  const early = Math.round((water * 0.4) / 5) * 5;
  const first = Math.round((early * FIRST_POUR[taste]) / 5) * 5;
  const late = Math.max(1, LATE_POURS[taste] - (roast === 'dark' ? 1 : 0));
  // What the scale reads after each pour, so rounding never loses water.
  const marks = [first, early, ...Array.from({ length: late }, (_, i) =>
    i === late - 1 ? water : Math.round((early + ((water - early) * (i + 1)) / late) / 5) * 5)];
  return {
    temp: ROAST_TEMP[roast] + PROCESS_TEMP[process],
    microns: START_MICRONS + ROAST_MICRONS[roast] + TASTE_MICRONS[taste] + PROCESS_MICRONS[process],
    water,
    pours: marks.map((to, i) => ({ at: i * POUR_EVERY_S, to, grams: to - (marks[i - 1] ?? 0) })),
  };
}

export function brewTimes({ pours }: ReturnType<typeof filterRecipe>): BrewTimes {
  return {
    total: pours.length * POUR_EVERY_S + POUR_EVERY_S / 3,
    maxCups: 1,
    steps: pours.map(({ at, to }, i) => ({
      at,
      text: {
        en: i === 0 ? `Pour to ${to} g and wet all the coffee` : `Pour to ${to} g on the scale`,
        sk: i === 0 ? `Zalejte na ${to} g a namočte všetku kávu` : `Dolejte na ${to} g na váhe`,
      },
    })),
    // A steady 5 g a second.
    pours: pours.map(({ at, to, grams }) => ({ from: at, to: at + grams / 5, grams: to })),
    done: {
      en: 'It should be through by now. Still dripping? Grind coarser next time.',
      sk: 'Teraz má byť pretečená. Ešte kvapká? Nabudúce meľte hrubšie.',
    },
  };
}

export const SOURCES: { href: string; label: string; used: Record<Lang, string> }[] = [
  {
    href: 'https://en.philocoffea.com/blogs/blog/coffee-brewing-method',
    label: 'Tetsu Kasuya, 4:6 method (Philocoffea)',
    used: { en: 'how the pours are split, cooler water for darker roasts', sk: 'rozdelenie zalievaní, chladnejšia voda pre tmavšie praženie' },
  },
  {
    href: 'https://kaffeemacher.ch/en/blogs/kaffeewissen/filter-coffee-preparation',
    label: 'Kaffeemacher',
    used: { en: 'temperature by roast, coffee per 100 ml', sk: 'teplota podľa praženia, množstvo kávy na 100 ml' },
  },
  {
    href: 'https://theroasterspack.com/blogs/news/how-to-best-brew-natural-coffees',
    label: 'The Roasters Pack',
    used: { en: 'cooler water for naturals, coarser for acidity, finer for body', sk: 'chladnejšia voda pre naturálne kávy, hrubšie pre aciditu, jemnejšie pre telo' },
  },
  {
    href: 'https://perfectdailygrind.com/2022/11/should-you-brew-experimentally-processed-coffees-differently/',
    label: 'Perfect Daily Grind, processing',
    used: { en: '88–93 °C for experimental processing', sk: '88 – 93 °C pre experimentálne spracovanie' },
  },
  {
    href: 'https://perfectdailygrind.com/2019/10/how-to-adjust-your-brewing-recipe-for-coffee-roast-level/',
    label: 'Perfect Daily Grind, roast levels',
    used: { en: 'finer for light roasts, coarser for dark', sk: 'jemnejšie pre svetlé praženie, hrubšie pre tmavé' },
  },
  {
    href: 'https://simonandbearns.coffee/en/blogs/kaffeeblog/filter-coffee-too-bitter-or-too-sour-causes-diagnosis-and-solutions',
    label: 'Simon & Bearns',
    used: { en: 'what to change when it tastes sour or bitter', sk: 'čo zmeniť, keď je káva kyslá alebo horká' },
  },
];
