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
  await carousel.locator('[role="group"]:not([inert])').getByRole('link').click();
  await expect(page).toHaveURL(/\/ai-coffee\/$/);
});

test('the carousel changes slides by itself until told to stop', async ({ page }) => {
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

for (const path of ['/', '/sk/']) {
  test(`every slide fits a phone with 200% text: ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(path);
    await page.addStyleTag({ content: 'html { font-size: 200%; }' });
    const slides = page.locator('[data-track] > [role="group"]');
    const overflow = await slides.evaluateAll((all) => all.map((slide) => slide.scrollWidth - slide.clientWidth));
    expect(overflow).toEqual(overflow.map(() => 0));
  });
}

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
