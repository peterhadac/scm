import { test, expect } from '@playwright/test';

test('the carousel turns with its arrows and dots, and stops turning by itself', async ({ page }) => {
  await page.goto('/');
  const carousel = page.getByRole('region', { name: 'What you can do here' });
  const heading = carousel.locator('[role="group"]:not([inert]) :is(h1, h2)');
  await expect(page.locator('h1')).toHaveCount(1);
  // Only the slide in view is there for the keyboard and screen readers.
  await expect(heading).toHaveText([/priced per 100 g/]);
  await carousel.getByRole('button', { name: 'Next slide' }).click();
  await expect(heading).toHaveText(['Who roasts near you?']);
  await expect(carousel.getByRole('button', { name: 'Change slides automatically' })).toBeVisible();
  await carousel.getByRole('button', { name: 'Go to slide 1' }).click();
  await expect(heading).toHaveText([/priced per 100 g/]);
  // Around the end.
  await carousel.getByRole('button', { name: 'Previous slide' }).click();
  await expect(heading).toHaveText(['Let your AI pick a coffee']);
  // At rest first: Playwright scrolls to what it clicks, which turns a moving carousel back.
  await expect.poll(() => carousel.locator('[data-track]').evaluate((el) => el.scrollWidth - el.clientWidth - el.scrollLeft)).toBeLessThan(1);
  await carousel.locator('[role="group"]:not([inert])').getByRole('link').click();
  await expect(page).toHaveURL(/\/ai-coffee\/$/);
});

test('the carousel changes slides by itself until told to stop', async ({ page }) => {
  // The fake clock would ask the moving backgrounds for hundreds of frames at once, and they hold up the page.
  await page.route(/MapRadar|RecipeRings|WeekRays|SlideGalaxy/, (route) => route.abort());
  await page.clock.install();
  await page.goto('/');
  const carousel = page.getByRole('region', { name: 'What you can do here' });
  await page.clock.runFor(8000);
  await expect(carousel.locator('[role="group"]:not([inert]) :is(h1, h2)')).toHaveText(['Who roasts near you?']);
  await carousel.getByRole('button', { name: 'Stop changing slides' }).click();
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.clock.runFor(20_000);
  await expect(carousel.locator('[role="group"]:not([inert]) :is(h1, h2)')).toHaveText(['Who roasts near you?']);
  // Pressed again it goes on, although the button keeps the focus.
  await carousel.getByRole('button', { name: 'Change slides automatically' }).click();
  await page.mouse.move(0, 0);
  await page.clock.runFor(8000);
  await expect(carousel.locator('[role="group"]:not([inert]) :is(h1, h2)')).toHaveText(['A V60 recipe for your coffee']);
});

// The AI slide is the last, one step back from the first; the week's isn't there every week.
for (const [name, button, rests] of [['radar', 'Go to slide 2', 7500], ['rings', 'Go to slide 3', 5000], ['stars', 'Previous slide', 5000]] as const) {
  test(`the ${name} on a slide move when it comes, then rest`, async ({ page }) => {
    await page.goto('/');
    const carousel = page.getByRole('region', { name: 'What you can do here' });
    await carousel.getByRole('button', { name: button }).click();
    const drawing = carousel.locator('[role="group"]:not([inert]) astro-island canvas');
    await expect(drawing).toBeVisible();
    await page.mouse.move(0, 0);
    const picture = async () => (await drawing.screenshot()).toString('base64');
    const before = await picture();
    await expect.poll(picture).not.toBe(before);
    await page.waitForTimeout(rests + 1500);
    const still = await picture();
    await page.waitForTimeout(400);
    expect(await picture()).toBe(still);
  });
}

test('the pause button stops the radar', async ({ page }) => {
  await page.goto('/');
  const carousel = page.getByRole('region', { name: 'What you can do here' });
  await carousel.getByRole('button', { name: 'Stop changing slides' }).click();
  await carousel.getByRole('button', { name: 'Go to slide 2' }).click();
  const drawing = carousel.locator('[role="group"]:not([inert]) astro-island canvas');
  await expect(drawing).toBeVisible();
  await page.mouse.move(0, 0);
  const picture = async () => (await drawing.screenshot()).toString('base64');
  // Its rings are still drawn, for about 2 seconds; the sweep never starts.
  await page.waitForTimeout(3500);
  const still = await picture();
  await page.waitForTimeout(400);
  expect(await picture()).toBe(still);
});

test('the question to the AI is typed once, and is whole for screen readers', async ({ page }) => {
  await page.goto('/');
  const carousel = page.getByRole('region', { name: 'What you can do here' });
  const letter = carousel.locator('.t-type > span').last();
  await expect(letter).toHaveCSS('opacity', '0');
  await carousel.getByRole('button', { name: 'Previous slide' }).click();
  await expect(carousel.locator('.sr-only', { hasText: '“Something fruity for my V60. What’s the best value right now?”' })).toBeAttached();
  await expect(letter).toHaveCSS('opacity', '1');
  await carousel.getByRole('button', { name: 'Previous slide' }).click();
  await expect(letter).toHaveCSS('opacity', '1');
});

test('the roasteries say whether we track them, and lead to their coffees or their shop', async ({ page }) => {
  await page.goto('/');
  const list = page.getByRole('region', { name: 'Roasters' });
  // The copies that close the loop are only for the eye.
  await expect(list.getByRole('listitem')).toHaveCount(15);
  await expect(list.locator('li')).toHaveCount(30);
  // It drifts by itself, until told to stop.
  const track = list.locator('[data-drift]');
  const left = () => track.evaluate((el) => el.scrollLeft);
  await track.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  await expect.poll(left).toBeGreaterThan(5);
  await list.getByRole('button', { name: 'Stop the logos' }).click();
  await page.mouse.move(0, 0);
  const stopped = await left();
  await page.waitForTimeout(400);
  expect(await left()).toBe(stopped);
  await expect(list.getByRole('link', { name: /Surfin Bird Not tracked yet/ })).toHaveAttribute('href', 'https://surfinbird.coffee/');
  await list.getByRole('link', { name: /Goriffee Prices tracked/ }).click();
  await expect(page).toHaveURL(/\/coffees\/\?roaster=Goriffee$/);
});

test('a question opens its answer and closes the one before', async ({ page }) => {
  await page.goto('/sk/');
  const faq = page.getByRole('region', { name: 'Čo ešte tu nájdete' });
  await faq.scrollIntoViewIfNeeded();
  await expect(page.locator('astro-island', { has: faq.getByRole('button') }).or(faq.locator('astro-island'))).not.toHaveAttribute('ssr', '');
  await expect(faq.getByRole('link')).toHaveCount(0);
  await faq.getByRole('button', { name: 'Ako si pripraviť filtrovanú kávu?' }).click();
  await expect(faq.getByRole('link')).toHaveText(['Recept na V60 s časovačom']);
  await faq.getByRole('button', { name: 'Ako dlho je káva čerstvá?' }).click();
  await expect(faq.getByRole('link')).toHaveText(['Čerstvosť a skladovanie']);
});
