// Structured brew recipes for the brew-method pages (issue #88).
// Parameters follow widely-published, recognized recipes (credited per
// entry) rewritten in our own words — recipe parameters are facts, their
// prose isn't copied. Grinder clicks are starting ranges counted from the
// fully-closed zero point, cross-checked between per-grinder guides
// (Comandante C40 ≈ 30 µm/click, Timemore C2 ≈ 33 µm/click, so C2 ≈ C40
// × 0.9); individual units and burr seating vary, so they're ranges, not
// gospel.
import type { Lang } from './i18n';

// When to do what, in seconds from the first pour. Taken from the steps.
export interface BrewTimes {
  total: number;
  // The most cups these times still suit in one go.
  maxCups: number;
  steps: { at: number; text: Record<Lang, string> }[];
  // Each pour, and what the scale reads (g) when it ends. Where the recipe
  // doesn't say how long a pour takes (V60 bloom, French press), `to` is a
  // comfortable pace of ours.
  pours: { from: number; to: number; grams: number }[];
  done: Record<Lang, string>;
}

export interface Recipe {
  title: Record<Lang, string>;
  description: Record<Lang, string>;
  // The everyday ratio behind the servings table (the recipe itself can
  // differ slightly).
  note: Record<Lang, string>;
  // [servings or batch size, coffee in g, water in ml]
  servings: { label: Record<Lang, string>; rows: [number | string, number, number][] };
  dose: string;
  water: string;
  ratio: string;
  temp: string;
  time: string;
  grindLabel: Record<Lang, string>;
  // Position band on the fine→coarse scale, 0 = finest, 1 = coarsest.
  grindBand: [number, number];
  c40: string;
  c2: string;
  // With `times`, the first step is the preparation and the next ones match
  // `times.steps` one to one; a step after those is for when time is up.
  // Texts there hold amounts as `{coffee}` or `{150}` (g of water in the
  // recipe as published); `scaleText` turns them into the chosen cups'.
  steps: Record<Lang, string[]>;
  // The preparation in two, where the drawing pours the rinse on its own.
  // recipeScene.ts draws one part per step: these two, then `steps` from the
  // second on, or all of `steps` when this is absent.
  prep?: Record<Lang, [string, string]>;
  // The figure shown beside the drawing during each of its steps.
  labels: string[];
  // Absent when nobody would stand and wait (cold brew).
  times?: BrewTimes;
  basedOn: { label: Record<Lang, string>; href: string };
}

// Grams of water poured by `elapsed` seconds, at an even pace within a pour.
export function pouredAt(pours: BrewTimes['pours'], elapsed: number): number {
  let before = 0;
  for (const { from, to, grams } of pours) {
    if (elapsed < to) return elapsed <= from ? before : before + ((grams - before) * (elapsed - from)) / (to - from);
    before = grams;
  }
  return before;
}

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export const scaleText = (text: string, coffee: number, scale: number) =>
  text.replace(/\{(\w+)\}/g, (_, amount) => String(amount === 'coffee' ? coffee : Math.round(Number(amount) * scale)));

export const RECIPES: Record<string, Recipe> = {
  v60: {
    title: { en: 'V60', sk: 'V60' },
    description: {
      en: 'Coffee-to-water ratios for brewing with a Hario V60 pour-over.',
      sk: 'Pomery kávy a vody pri príprave cez Hario V60.',
    },
    note: {
      en: 'A 1:16.67 coffee-to-water ratio (6 g coffee per 100 ml water), scaled by servings.',
      sk: 'Pomer kávy k vode 1:16,67 (6 g kávy na 100 ml vody), prispôsobený počtu porcií.',
    },
    servings: {
      label: { en: 'Cups', sk: 'Šálky' },
      rows: [
        [1, 9, 150],
        [2, 18, 300],
        [3, 27, 450],
        [4, 36, 600],
        [5, 45, 750],
        [6, 54, 900],
        [7, 63, 1050],
        [8, 72, 1200],
        [9, 81, 1350],
        [10, 90, 1500],
      ],
    },
    dose: '15 g',
    water: '250 g (~95 °C)',
    ratio: '1:16.7 (60 g/L)',
    temp: '92–96 °C',
    time: '3:00–3:30',
    grindLabel: { en: 'medium-fine', sk: 'stredne jemné' },
    grindBand: [0.3, 0.45],
    c40: '20–24',
    c2: '17–19',
    prep: {
      en: ['Rinse the paper filter with hot water, then tip that water out.', 'Add {coffee} g of coffee, make a well in the middle.'],
      sk: ['Prepláchnite papierový filter horúcou vodou a vodu vylejte.', 'Nasypte {coffee} g kávy, urobte v strede jamku.'],
    },
    labels: ['', '15 g', '30 g', '150 g', '250 g', '3:00–3:30'],
    steps: {
      en: [
        'Rinse the paper filter, add {coffee} g of coffee, make a well in the middle.',
        'Bloom: pour 2× the coffee weight ({30} g) of water, swirl, wait 45 s.',
        'Pour to 60 % of total ({150} g) in slow circles by ~1:15.',
        'Top up to {250} g by ~1:45, stir once, swirl gently.',
        'Drawdown should finish around 3:00–3:30. Finer if sour, coarser if bitter.',
      ],
      sk: [
        'Prepláchnite papierový filter, nasypte {coffee} g kávy, urobte v strede jamku.',
        'Bloom: zalejte 2× hmotnosť kávy ({30} g) vody, zakrúžte, počkajte 45 s.',
        'Do ~1:15 dolejte pomalými kruhmi na 60 % celku ({150} g).',
        'Do ~1:45 dolejte na {250} g, raz premiešajte, jemne zakrúžte.',
        'Pretečenie má skončiť okolo 3:00–3:30. Kyslé → jemnejšie, horké → hrubšie.',
      ],
    },
    times: {
      total: 210,
      maxCups: 4,
      pours: [{ from: 0, to: 10, grams: 30 }, { from: 45, to: 75, grams: 150 }, { from: 75, to: 105, grams: 250 }],
      steps: [
        { at: 0, text: { en: 'Pour {30} g of water and swirl', sk: 'Zalejte {30} g vody a zakrúžte' } },
        { at: 45, text: { en: 'Pour slowly to {150} g', sk: 'Pomaly dolejte na {150} g' } },
        { at: 75, text: { en: 'Top up to {250} g', sk: 'Dolejte na {250} g' } },
        { at: 105, text: { en: 'Stir once, swirl, let it drain', sk: 'Raz premiešajte, zakrúžte a nechajte pretiecť' } },
      ],
      done: {
        en: 'It should be through by now. Still dripping? Grind coarser next time.',
        sk: 'Teraz má byť pretečená. Ešte kvapká? Nabudúce meľte hrubšie.',
      },
    },
    basedOn: {
      label: { en: "James Hoffmann's Ultimate V60 Technique", sk: 'Ultimate V60 Technique Jamesa Hoffmanna' },
      href: 'https://www.youtube.com/watch?v=AI4ynXzkSQo',
    },
  },
  aeropress: {
    title: { en: 'Aeropress', sk: 'Aeropress' },
    description: {
      en: 'Coffee-to-water ratios for brewing with an Aeropress.',
      sk: 'Pomery kávy a vody pri príprave v Aeropresse.',
    },
    note: {
      en: 'A 1:15 coffee-to-water ratio (15 g coffee per 225 ml water) for a standard single serving. Use a medium-fine grind and steep for about 1–2 minutes before pressing.',
      sk: 'Pomer kávy k vode 1:15 (15 g kávy na 225 ml vody) pre štandardnú jednu porciu. Použite stredne jemné mletie a lúhujte približne 1–2 minúty pred pretlačením.',
    },
    servings: {
      label: { en: 'Cups', sk: 'Šálky' },
      rows: [
        [1, 15, 225],
        [2, 30, 450],
        [3, 45, 675],
        [4, 60, 900],
      ],
    },
    dose: '14 g',
    water: '200 g',
    ratio: '1:14',
    temp: '85–90 °C',
    time: '~2:30',
    grindLabel: { en: 'medium', sk: 'stredné' },
    grindBand: [0.25, 0.4],
    c40: '16–18',
    c2: '14–16',
    prep: {
      en: ['Put the paper filter in the cap and rinse it with hot water, then tip that water out.', 'Fix the cap to the chamber, standard (upright) position, and add {coffee} g of coffee.'],
      sk: ['Vložte papierový filter do sitka, prepláchnite ho horúcou vodou a vodu vylejte.', 'Nasaďte sitko na komoru, štandardná (vzpriamená) poloha, a nasypte {coffee} g kávy.'],
    },
    labels: ['', '14 g', '200 g', '2:00', '~30 s'],
    steps: {
      en: [
        'Standard (upright) position, rinsed paper filter, {coffee} g of coffee. Two cups need the Aeropress XL.',
        'Pour all {200} g of water within ~15 s.',
        'Stir 3× gently, cap on, steep to 2:00.',
        'Press slowly for ~30 s, stopping at the hiss.',
      ],
      sk: [
        'Štandardná (vzpriamená) poloha, prepláchnutý papierový filter, {coffee} g kávy. Na dve šálky treba Aeropress XL.',
        'Do ~15 s zalejte všetkých {200} g vody.',
        'Trikrát jemne premiešajte, nasaďte piest, lúhujte do 2:00.',
        'Tlačte pomaly ~30 s a zastavte pri zasyčaní.',
      ],
    },
    times: {
      total: 150,
      maxCups: 2,
      pours: [{ from: 0, to: 15, grams: 200 }],
      steps: [
        { at: 0, text: { en: 'Pour all {200} g of water', sk: 'Zalejte všetkých {200} g vody' } },
        { at: 15, text: { en: 'Stir 3 times, cap on, let it steep', sk: 'Trikrát premiešajte, nasaďte piest a lúhujte' } },
        { at: 120, text: { en: 'Press slowly, stop at the hiss', sk: 'Tlačte pomaly a zastavte pri zasyčaní' } },
      ],
      done: { en: 'Done. Enjoy your coffee.', sk: 'Hotovo. Dobrú chuť.' },
    },
    basedOn: {
      label: { en: 'World AeroPress Championship recipes', sk: 'recepty World AeroPress Championship' },
      href: 'https://www.worldaeropresschampionship.com/recipes',
    },
  },
  'french-press': {
    title: { en: 'French Press', sk: 'French Press' },
    description: {
      en: 'Coffee-to-water ratios for brewing with a French press.',
      sk: 'Pomery kávy a vody pri príprave vo french presse.',
    },
    note: {
      en: 'A 1:15 coffee-to-water ratio (10 g coffee per 150 ml water), scaled by servings. Use a coarse grind and steep for about 4 minutes.',
      sk: 'Pomer kávy k vode 1:15 (10 g kávy na 150 ml vody), prispôsobený počtu porcií. Použite hrubé mletie a lúhujte približne 4 minúty.',
    },
    servings: {
      label: { en: 'Cups', sk: 'Šálky' },
      rows: [
        [1, 10, 150],
        [2, 20, 300],
        [3, 30, 450],
        [4, 40, 600],
        [5, 50, 750],
        [6, 60, 900],
        [7, 70, 1050],
        [8, 80, 1200],
        [9, 90, 1350],
        [10, 100, 1500],
      ],
    },
    dose: '30 g',
    water: '500 g',
    ratio: '1:16.7 (60 g/L)',
    temp: '~95 °C',
    time: '4:00 + 5–8 min rest',
    grindLabel: { en: 'medium-coarse', sk: 'stredne hrubé' },
    grindBand: [0.6, 0.8],
    c40: '30–35',
    c2: '26–29',
    labels: ['30 g', '500 g', '4:00', '+5–8 min', ''],
    steps: {
      en: [
        'Add {coffee} g of coffee to the press.',
        'Pour all {500} g of water, steep 4 minutes.',
        'Stir the crust, scoop off the foam and floating grounds.',
        'Rest another 5–8 minutes so fines settle.',
        'Press the plunger only to the surface — don\'t plunge through — and pour gently.',
      ],
      sk: [
        'Nasypte do french pressu {coffee} g kávy.',
        'Zalejte všetkých {500} g vody a lúhujte 4 minúty.',
        'Premiešajte kôrku a zoberte penu s plávajúcimi časticami.',
        'Nechajte ešte 5–8 minút odstáť, aby jemné častice klesli.',
        'Piest zatlačte len po hladinu — nepretláčajte — a nalievajte opatrne.',
      ],
    },
    times: {
      total: 540,
      maxCups: 6,
      pours: [{ from: 0, to: 30, grams: 500 }],
      steps: [
        { at: 0, text: { en: 'Pour all {500} g of water, let it steep', sk: 'Zalejte všetkých {500} g vody a lúhujte' } },
        { at: 240, text: { en: 'Stir the crust, scoop off the foam', sk: 'Premiešajte kôrku a zoberte penu' } },
        { at: 300, text: { en: 'Let it rest', sk: 'Nechajte odstáť' } },
      ],
      done: {
        en: 'Ready to pour. Up to 3 minutes more makes it clearer.',
        sk: 'Môžete nalievať. Ešte do 3 minút odstátia a bude čistejšia.',
      },
    },
    basedOn: {
      label: { en: "James Hoffmann's French press method", sk: 'French press metóda Jamesa Hoffmanna' },
      href: 'https://www.youtube.com/watch?v=st571DYYTR8',
    },
  },
  'cold-brew': {
    title: { en: 'Cold Brew', sk: 'Cold brew' },
    description: {
      en: 'Coffee-to-water ratios for brewing cold brew.',
      sk: 'Pomery kávy a vody pri príprave cold brew.',
    },
    note: {
      en: 'A roughly 1:14 coffee-to-water ratio, scaled by batch size. Use a coarse grind and steep in the refrigerator for 12–24 hours, then strain.',
      sk: 'Pomer kávy k vode približne 1:14, prispôsobený veľkosti dávky. Použite hrubé mletie a lúhujte v chladničke 12–24 hodín, potom sceďte.',
    },
    servings: {
      label: { en: 'Batch', sk: 'Dávka' },
      rows: [
        ['700 ml', 50, 700],
        ['1 l', 70, 1000],
      ],
    },
    dose: '70 g',
    water: '1000 g (cold)',
    ratio: '1:14',
    temp: '4–20 °C',
    time: '12–24 h',
    grindLabel: { en: 'coarse', sk: 'hrubé' },
    grindBand: [0.8, 1.0],
    c40: '35–40',
    c2: '30–34',
    labels: ['70 g', '1000 g', '12–24 h', '', ''],
    steps: {
      en: [
        'Add {coffee} g of coffee to a jar.',
        'Pour in {1000} g of cold water, stir until all the coffee is wet.',
        'Steep 12–24 h in the fridge (longer = stronger and heavier).',
        'Strain through a paper filter or fine sieve.',
        'Serve over ice; dilute with water or milk to taste.',
      ],
      sk: [
        'Nasypte do nádoby {coffee} g kávy.',
        'Zalejte {1000} g studenej vody a premiešajte, kým nie je káva celá zmáčaná.',
        'Lúhujte 12–24 h v chladničke (dlhšie = silnejšie a plnšie).',
        'Preceďte cez papierový filter alebo jemné sitko.',
        'Podávajte na ľade; podľa chuti zrieďte vodou alebo mliekom.',
      ],
    },
    basedOn: {
      label: { en: 'standard immersion cold-brew practice', sk: 'štandardný imerzný cold brew' },
      href: 'https://www.youtube.com/watch?v=PApBycDrPo0',
    },
  },
};
