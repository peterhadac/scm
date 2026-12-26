// The drink recipes, as the layers you pour. DrinkPage.astro draws them as
// one glass the width of the page.
import type { Lang } from './i18n';

type Text = Record<Lang, string>;

export interface Layer {
  // What the layer is made of; decides how it is drawn.
  fill: 'coffee' | 'milk' | 'foam' | 'tonic';
  // Frozen pieces sitting in this layer.
  cubes?: 'espresso' | 'ice';
  name: Text;
  note?: Text;
  steps: Text[];
}

export interface Drink {
  title: string;
  description: Text;
  // Which coffee page to buy the beans from.
  beans: 'filter' | 'espresso';
  // A brew guide that covers the first step.
  guide?: string;
  // In pouring order: the first layer is the bottom of the glass.
  layers: Layer[];
}

const espressoCubes = {
  cubes: 'espresso' as const,
  name: { en: '3 espresso ice cubes', sk: '3 kocky zamrazeného espressa' },
  note: { en: 'Equal to one double espresso', sk: 'Zodpovedá jednému dvojitému espressu' },
};

export const DRINKS: Record<string, Drink> = {
  'espresso-cube-tonic': {
    title: 'Espresso Cube Tonic',
    description: { en: 'Espresso ice cubes topped with tonic water.', sk: 'Kocky zamrazeného espressa zaliate tonikom.' },
    beans: 'espresso',
    layers: [
      {
        fill: 'tonic',
        ...espressoCubes,
        steps: [
          { en: 'Freeze brewed espresso into cubes ahead of time.', sk: 'Vopred zamrazte pripravené espresso do kociek.' },
          { en: 'Fill a glass with the espresso cubes.', sk: 'Naplňte pohár kockami espressa.' },
        ],
      },
      {
        fill: 'tonic',
        name: { en: 'Tonic water', sk: 'Tonik' },
        note: { en: '1.5 dcl (150 ml)', sk: '1,5 dcl (150 ml)' },
        steps: [{ en: 'Top with the tonic water.', sk: 'Zalejte tonikom.' }],
      },
    ],
  },
  'espresso-cube-cappuccino': {
    title: 'Espresso Cube Cappuccino',
    description: { en: 'Espresso ice cubes with hot milk.', sk: 'Kocky zamrazeného espressa s horúcim mliekom.' },
    beans: 'espresso',
    layers: [
      {
        fill: 'milk',
        ...espressoCubes,
        steps: [{ en: 'Place the espresso ice cubes in a cup.', sk: 'Do šálky vložte kocky zamrazeného espressa.' }],
      },
      {
        fill: 'milk',
        name: { en: 'Hot milk', sk: 'Horúce mlieko' },
        steps: [{ en: 'Top with hot milk.', sk: 'Zalejte horúcim mliekom.' }],
      },
    ],
  },
  filterccino: {
    title: 'Filterccino',
    description: { en: 'Filter coffee with hot milk.', sk: 'Filtrovaná káva s horúcim mliekom.' },
    beans: 'filter',
    guide: 'v60',
    layers: [
      {
        fill: 'coffee',
        name: { en: 'Filter coffee', sk: 'Filtrovaná káva' },
        steps: [{ en: 'Brew filter coffee.', sk: 'Pripravte filtrovanú kávu.' }],
      },
      {
        fill: 'milk',
        name: { en: 'Hot milk', sk: 'Horúce mlieko' },
        steps: [{ en: 'Top with hot milk.', sk: 'Zalejte horúcim mliekom.' }],
      },
    ],
  },
  'filter-ice-cappuccino': {
    title: 'Filter Ice Cappuccino',
    description: { en: 'Filter coffee with iced foamed milk.', sk: 'Filtrovaná káva so studenou mliečnou penou.' },
    beans: 'filter',
    guide: 'v60',
    layers: [
      {
        fill: 'coffee',
        cubes: 'ice',
        name: { en: 'Filter coffee on ice', sk: 'Filtrovaná káva na ľade' },
        steps: [{ en: 'Brew filter coffee and pour over ice.', sk: 'Pripravte filtrovanú kávu a nalejte na ľad.' }],
      },
      {
        fill: 'foam',
        name: { en: 'Cold milk foam', sk: 'Studená mliečna pena' },
        steps: [{ en: 'Top with ice foamed milk.', sk: 'Navrch pridajte studenú mliečnu penu.' }],
      },
    ],
  },
  'french-press': {
    title: 'French Press',
    description: { en: 'Coffee brewed in a French press.', sk: 'Káva pripravená vo french presse.' },
    beans: 'filter',
    guide: 'french-press',
    layers: [
      {
        fill: 'coffee',
        name: { en: 'French press coffee', sk: 'Káva z french pressu' },
        steps: [
          { en: 'Brew coffee using a French press.', sk: 'Pripravte kávu vo french presse.' },
          { en: 'Serve.', sk: 'Podávajte.' },
        ],
      },
    ],
  },
};
