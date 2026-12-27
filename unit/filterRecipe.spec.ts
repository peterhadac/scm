import { test, expect } from '@playwright/test';
import { brewTimes, C40_CLICK_MICRONS, COFFEE_G, filterRecipe, PROCESSES, ROASTS, TASTES, type Choice } from '@/lib/filterRecipe';

const EVERY: Choice[] = TASTES.flatMap((taste) => ROASTS.flatMap((roast) => PROCESSES.map((process) => ({ taste, roast, process }))));
const name = (c: Choice) => `${c.taste}, ${c.roast}, ${c.process}`;

test('every choice gives a recipe someone can brew', () => {
  for (const choice of EVERY) {
    const { temp, microns, water, pours } = filterRecipe(choice);
    const check = (value: number, min: number, max: number, what: string) => {
      expect(value, `${name(choice)}: ${what}`).toBeGreaterThanOrEqual(min);
      expect(value, `${name(choice)}: ${what}`).toBeLessThanOrEqual(max);
    };
    // The range of the guides in SOURCES.
    check(temp, 83, 98, 'temperature');
    // Filter grind on a Comandante, where the page shows whole clicks.
    check(microns / C40_CLICK_MICRONS, 20, 30, 'clicks');
    expect(microns % C40_CLICK_MICRONS, name(choice)).toBe(0);
    check(water / COFFEE_G, 15, 17, 'water per gram of coffee');
    // Enough to wet all the coffee.
    check(pours[0].grams, 2 * COFFEE_G, 4 * COFFEE_G, 'first pour');
  }
});

test('the pours add up to the water, in steps a kitchen scale can follow', () => {
  for (const choice of EVERY) {
    const { water, pours } = filterRecipe(choice);
    let poured = 0;
    for (const { grams, to } of pours) {
      expect(grams, name(choice)).toBeGreaterThan(0);
      expect(to, name(choice)).toBe((poured += grams));
      expect(to % 5, name(choice)).toBe(0);
    }
    expect(poured, name(choice)).toBe(water);
  }
});

test('each choice moves the recipe the way the guides say', () => {
  const base: Choice = { taste: 'sweet', roast: 'medium', process: 'washed' };
  const get = (over: Partial<Choice>) => filterRecipe({ ...base, ...over });
  const falls = (values: number[]) => expect(values).toEqual([...new Set(values)].sort((a, b) => b - a));

  // A darker roast wants cooler water and a coarser grind.
  falls(ROASTS.map((roast) => get({ roast }).temp));
  falls(ROASTS.map((roast) => -get({ roast }).microns));
  // Kasuya: a dark roast brews thick, so one pour fewer.
  expect(get({ taste: 'full', roast: 'dark' }).pours.length).toBe(get({ taste: 'full' }).pours.length - 1);
  // From bright to full: finer, less water, more pours.
  falls(TASTES.map((taste) => get({ taste }).microns));
  falls(TASTES.map((taste) => get({ taste }).water));
  falls(TASTES.map((taste) => -get({ taste }).pours.length));
  // From washed to anaerobic: cooler, and never finer.
  falls(PROCESSES.map((process) => get({ process }).temp));
  for (const process of PROCESSES) expect(get({ process }).microns).toBeGreaterThanOrEqual(get({}).microns);
});

test('the timer has one step per pour, each done before the next starts', () => {
  for (const choice of EVERY) {
    const recipe = filterRecipe(choice);
    const times = brewTimes(recipe);
    expect(times.steps.map((s) => s.at), name(choice)).toEqual(recipe.pours.map((p) => p.at));
    times.pours.forEach(({ from, to, grams }, i) => {
      expect(to, name(choice)).toBeGreaterThan(from);
      expect(to, name(choice)).toBeLessThan(times.pours[i + 1]?.from ?? times.total);
      for (const lang of ['en', 'sk'] as const) expect(times.steps[i].text[lang]).toContain(`${grams} g`);
    });
    expect(times.pours.at(-1)!.grams, name(choice)).toBe(recipe.water);
    // A V60 this size takes 2.5 to 4 minutes.
    expect(times.total, name(choice)).toBeGreaterThanOrEqual(150);
    expect(times.total, name(choice)).toBeLessThanOrEqual(240);
  }
});
