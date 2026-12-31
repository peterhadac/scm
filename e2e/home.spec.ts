import { test, expect, type Page } from '@playwright/test';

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

// The slide in view, once it has stopped and its background can draw.
async function arrive(page: Page, button: string) {
  const carousel = page.getByRole('region', { name: 'What you can do here' });
  // Typed letters over the picture would pass for motion of the background.
  await page.addStyleTag({ content: '.t-type { visibility: hidden; }' });
  await carousel.getByRole('button', { name: button }).click();
  // By its place: just after the click the first slide is still the one in view.
  const slides = carousel.locator('[role="group"]');
  const slide = button === 'Previous slide' ? slides.last() : slides.nth(Number(button.slice(-1)) - 1);
  await expect(slide).toHaveAttribute('data-motion', 'go');
  await expect(slide.locator('astro-island:not([ssr]) canvas')).toBeVisible();
  await page.mouse.move(0, 0);
  const picture = async () => (await slide.locator('canvas').screenshot()).toString('base64');
  const moves = async () => {
    const before = await picture();
    await page.waitForTimeout(300);
    return (await picture()) !== before;
  };
  return { carousel, moves };
}

// The AI slide is the last, one step back from the first; the week's isn't there every week.
for (const [name, button] of [['radar', 'Go to slide 2'], ['rings', 'Go to slide 3'], ['stars', 'Previous slide']]) {
  test(`the ${name} on a slide move when it comes, then rest`, async ({ page }) => {
    await page.goto('/');
    const { moves } = await arrive(page, button);
    expect(await moves()).toBe(true);
    await expect.poll(moves, { timeout: 15_000 }).toBe(false);
  });
}

test('the pause button stops the radar', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Stop changing slides' }).click();
  const { moves } = await arrive(page, 'Go to slide 2');
  expect(await moves()).toBe(false);
});

test('the question to the AI is typed once, and only when its slide is reached', async ({ page }) => {
  await page.goto('/');
  const carousel = page.getByRole('region', { name: 'What you can do here' });
  const letter = carousel.locator('.t-type > span').last();
  await expect(carousel.locator('[data-motion="go"]')).toHaveCount(1);
  await expect(letter).toHaveCSS('opacity', '0');
  await expect(carousel.locator('.sr-only', { hasText: '“Something fruity for my V60. What’s the best value right now?”' })).toBeAttached();
  await carousel.getByRole('button', { name: 'Previous slide' }).click();
  await expect(letter).toHaveCSS('opacity', '1', { timeout: 15_000 });
  // The slides that only passed by still wait for their turn.
  await expect(carousel.locator('[data-motion="go"]')).toHaveCount(2);
  await carousel.getByRole('button', { name: 'Previous slide' }).click();
  await expect(carousel.locator('[data-motion="go"]')).toHaveCount(3);
  await carousel.getByRole('button', { name: 'Next slide' }).click();
  await expect(carousel.locator('[role="group"]').last()).not.toHaveAttribute('inert');
  expect(await letter.evaluate((el) => el.getAnimations().length)).toBe(0);
});

for (const path of ['/', '/sk/']) {
  test(`every slide fits a phone with 200% text: ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(path);
    // The backgrounds are wider than their slide on purpose, and cut off.
    await page.addStyleTag({ content: 'html { font-size: 200%; } [data-track] div[aria-hidden] { display: none; }' });
    const slides = page.locator('[data-track] > [role="group"]');
    const overflow = await slides.evaluateAll((all) => all.map((slide) => slide.scrollWidth - slide.clientWidth));
    expect(overflow).toEqual(overflow.map(() => 0));
  });
}

test('the roasteries are ones we track, and lead to their coffees', async ({ page }) => {
  await page.goto('/');
  const list = page.getByRole('region', { name: 'Roasters' });
  // The copies that close the loop are only for the eye.
  await expect(list.getByRole('listitem')).toHaveCount(12);
  await expect(list.locator('li')).toHaveCount(24);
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
  await list.getByRole('link', { name: 'Goriffee' }).click();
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
