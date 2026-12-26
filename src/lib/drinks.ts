// The drink recipes, as the layers you pour. Each drink also needs a drawing
// in recipeScene.ts, with one part per step.
import type { Lang } from './i18n';

type Text = Record<Lang, string>;

export interface Layer {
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
  name: { en: '3 espresso ice cubes', sk: '3 kocky ľadového espressa' },
  note: { en: 'Equal to one double shot', sk: 'Zodpovedá jednému dvojitému shotu' },
};

export const DRINKS: Record<string, Drink> = {
  'espresso-cube-tonic': {
    title: 'Espresso Cube Tonic',
    description: { en: 'Espresso ice cubes topped with tonic water.', sk: 'Kocky ľadového espressa zaliate tonikom.' },
    beans: 'espresso',
    layers: [
      {
        ...espressoCubes,
        steps: [
          { en: 'Freeze brewed espresso into cubes ahead of time.', sk: 'Vopred zamrazte uvarené espresso do kociek.' },
          { en: 'Fill a glass with the espresso cubes.', sk: 'Naplňte pohár kockami espressa.' },
        ],
      },
      {
        name: { en: 'Tonic water', sk: 'Tonik' },
        note: { en: '1.5 dcl (150 ml)', sk: '1,5 dcl (150 ml)' },
        steps: [{ en: 'Top with the tonic water.', sk: 'Zalejte tonikom.' }],
      },
    ],
  },
  'espresso-cube-cappuccino': {
    title: 'Espresso Cube Cappuccino',
    description: { en: 'Espresso ice cubes with hot milk.', sk: 'Kocky ľadového espressa s horúcim mliekom.' },
    beans: 'espresso',
    layers: [
      {
        ...espressoCubes,
        steps: [{ en: 'Place the espresso ice cubes in a cup.', sk: 'Do šálky vložte kocky ľadového espressa.' }],
      },
      {
        name: { en: 'Hot milk', sk: 'Horúce mlieko' },
        steps: [{ en: 'Top with hot milk.', sk: 'Zalejte horúcim mliekom.' }],
      },
    ],
  },
  filterccino: {
    title: 'Filterccino',
    description: { en: 'Filter coffee with hot milk.', sk: 'Filter káva s horúcim mliekom.' },
    beans: 'filter',
    guide: 'v60',
    layers: [
      {
        name: { en: 'Filter coffee', sk: 'Filter káva' },
        steps: [{ en: 'Brew filter coffee.', sk: 'Uvarte filter kávu.' }],
      },
      {
        name: { en: 'Hot milk', sk: 'Horúce mlieko' },
        steps: [{ en: 'Top with hot milk.', sk: 'Zalejte horúcim mliekom.' }],
      },
    ],
  },
  'filter-ice-cappuccino': {
    title: 'Filter Ice Cappuccino',
    description: { en: 'Filter coffee with iced foamed milk.', sk: 'Filter káva s ľadovou mliečnou penou.' },
    beans: 'filter',
    guide: 'v60',
    layers: [
      {
        name: { en: 'Filter coffee on ice', sk: 'Filter káva na ľade' },
        steps: [{ en: 'Brew filter coffee and pour over ice.', sk: 'Uvarte filter kávu a nalejte na ľad.' }],
      },
      {
        name: { en: 'Cold milk foam', sk: 'Studená mliečna pena' },
        steps: [{ en: 'Top with ice foamed milk.', sk: 'Zalejte ľadovou napenenou mliečnou penou.' }],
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
        name: { en: 'French press coffee', sk: 'Káva z french pressu' },
        steps: [
          { en: 'Brew coffee using a French press.', sk: 'Uvarte kávu vo french presse.' },
          { en: 'Serve.', sk: 'Podávajte.' },
        ],
      },
    ],
  },
};
