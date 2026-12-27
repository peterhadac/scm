import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { bigRoaster, poorCoffee, richCoffee, smallRoaster } from './examples';

// Accessibility gate (issue #63): fail on serious/critical axe violations
// on the pages that matter most — the table (the product) in both locales.
// Minor/moderate findings are reported in CI logs but don't fail, so the
// gate stays actionable instead of noisy.

async function seriousViolations(page: import('@playwright/test').Page) {
  // The rows' staggered entry animation blends ancestor opacity into
  // axe's computed colors — scanning mid-fade reports phantom contrast
  // failures (two identical badges measured 3.02 vs 4.09 during the
  // fade). Let the animation finish before measuring steady state.
  await page.waitForTimeout(2000);
  const results = await new AxeBuilder({ page })
    // Ko-fi's injected donate widget (iframe without title, img without
    // alt, sub-4.5:1 button text) is third-party DOM we can't fix here.
    .exclude('[id^="kofi-wo-container"]')
    // Off in axe by default. Not on the map: its crowded dots can miss 24px,
    // but the list under it has every link (WCAG 2.5.8's "equivalent" exception).
    .options({ rules: { 'target-size': { enabled: !page.url().includes('/map/') } } })
    .analyze();
  const gate = results.violations.filter((v) =>
    ['serious', 'critical'].includes(v.impact ?? ''),
  );
  const minor = results.violations.filter((v) => !gate.includes(v));
  if (minor.length) {
    console.log(
      'axe (non-gating):',
      minor.map((v) => `${v.impact}:${v.id}(${v.nodes.length})`).join(', '),
    );
  }
  // Readable failure output: rule id, impact, and the first offending node.
  return gate.map(
    (v) => `${v.impact}:${v.id} x${v.nodes.length} e.g. ${v.nodes[0]?.target?.join(' ')}`,
  );
}

test('coffees page has no serious/critical a11y violations', async ({ page }) => {
  await page.goto('/scm/coffees/');
  await expect(page.locator('#coffee-table')).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
});

test('Slovak coffees page has no serious/critical a11y violations', async ({ page }) => {
  await page.goto('/scm/sk/coffees/');
  await expect(page.locator('#coffee-table')).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
});

for (const path of [
  '/scm/',
  '/scm/sk/',
  '/scm/map/',
  '/scm/origins/',
  '/scm/origins/colombia/',
  '/scm/this-week/',
  '/scm/stats/',
  '/scm/ai-coffee/',
  '/scm/about-data/',
  '/scm/knowledge/',
  '/scm/knowledge/brewing/',
  '/scm/drinks/filterccino/',
  '/scm/drinks/espresso-cube-tonic/',
  '/scm/brew-methods/v60/',
  '/scm/filter-recipe/',
  '/scm/404.html',
  `/scm${richCoffee.path}`,
  `/scm/sk${richCoffee.path}`,
  `/scm${poorCoffee.path}`,
  `/scm${bigRoaster.path}`,
  `/scm/sk${bigRoaster.path}`,
  `/scm/sk${smallRoaster.path}`,
]) {
  test(`${path} has no serious/critical a11y violations`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('main h1')).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });
}

test('open filter, comparison, menu and search have no serious/critical a11y violations', async ({ page }) => {
  // A short table: three scans of the full one take too long.
  await page.goto('/scm/coffees/decaf/');
  await expect(page.locator('#result-count')).not.toHaveText('');
  await page.locator('#filter-origin').click();
  await expect(page.getByRole('option').first()).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  await page.keyboard.press('Escape');

  const ticks = page.locator('#coffee-table').getByRole('checkbox');
  await ticks.nth(0).click();
  await ticks.nth(1).click();
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  expect(await seriousViolations(page)).toEqual([]);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  expect(await seriousViolations(page)).toEqual([]);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('option').first()).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
});
