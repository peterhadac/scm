import { test, expect, type Locator, type Page } from '@playwright/test';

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
  await expect(heading).toHaveText(['Let ChatGPT pick a coffee']);
  // At rest first: Playwright scrolls to what it clicks, which turns a moving carousel back.
  await expect.poll(() => carousel.locator('[data-track]').evaluate((el) => el.scrollWidth - el.clientWidth - el.scrollLeft)).toBeLessThan(1);
  await carousel.locator('[role="group"]:not([inert])').getByRole('link').click();
  await expect(page).toHaveURL(/\/ai-coffee\/$/);
});

test('the carousel changes slides by itself until told to stop', async ({ page }) => {
  // The fake clock would ask the moving backgrounds for hundreds of frames at once, and they hold up the page.
  await page.route(/MapRadar|RecipeRings|WeekRays/, (route) => route.abort());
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

// How many different pictures the background of a slide has drawn so far. The page
// counts them itself: on a slow machine a motion is over before a test can look twice.
async function watchDrawings(page: Page) {
  await page.addInitScript(() => {
    const draw = WebGL2RenderingContext.prototype.drawArrays;
    WebGL2RenderingContext.prototype.drawArrays = function (...args) {
      draw.apply(this, args);
      if (this.getParameter(this.FRAMEBUFFER_BINDING)) return;
      const { width, height } = this.canvas;
      const pixels = new Uint8Array(width * height * 4);
      this.readPixels(0, 0, width, height, this.RGBA, this.UNSIGNED_BYTE, pixels);
      let hash = 0;
      for (let i = 0; i < pixels.length; i += 7) hash = (hash * 31 + pixels[i]) | 0;
      const canvas = this.canvas as HTMLCanvasElement & { drawn?: Set<number> };
      (canvas.drawn ??= new Set()).add(hash);
    };
  });
  await page.goto('/');
  const slides = page.locator('[data-carousel] [role="group"]');
  return async (button: string) => {
    await page.getByRole('button', { name: button }).click();
    const slide = slides.nth(Number(button.slice(-1)) - 1);
    await expect(slide).toHaveAttribute('data-motion', 'go', { timeout: 15_000 });
    await page.mouse.move(0, 0);
    const canvas = slide.locator('astro-island:not([ssr]) canvas');
    return () => canvas.evaluate((el: HTMLCanvasElement & { drawn?: Set<number> }) => el.drawn?.size ?? 0);
  };
}

// The week's slide isn't there every week.
for (const [name, button] of [['radar', 'Go to slide 2'], ['rings', 'Go to slide 3']]) {
  test(`the ${name} on a slide move when it comes, then rest`, async ({ page }) => {
    const pictures = await (await watchDrawings(page))(button);
    // Standing still it draws 2 at most: before and after it gets its size.
    await expect.poll(pictures, { timeout: 15_000 }).toBeGreaterThan(4);
    await expect.poll(async () => {
      const before = await pictures();
      await page.waitForTimeout(1000);
      return (await pictures()) - before;
    }, { timeout: 20_000 }).toBe(0);
  });
}

test('the pause button stops the radar', async ({ page }) => {
  const goTo = await watchDrawings(page);
  await page.getByRole('button', { name: 'Stop changing slides' }).click();
  const pictures = await goTo('Go to slide 2');
  await expect.poll(pictures).toBeGreaterThan(0);
  await page.waitForTimeout(1500);
  expect(await pictures()).toBeLessThanOrEqual(2);
});

test('the first and the last slide stand still, and a slide only passed by waits for its turn', async ({ page }) => {
  await page.goto('/');
  const carousel = page.getByRole('region', { name: 'What you can do here' });
  const slides = carousel.locator('[role="group"]');
  const still = async (slide: Locator) => {
    await expect(slide.locator('canvas, astro-island')).toHaveCount(0);
    expect(await slide.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
  };
  // At once: a finished animation is no longer listed.
  await still(slides.first());
  await expect(carousel.locator('[data-motion="go"]')).toHaveCount(1);
  await expect(slides.first()).toContainText(/\d+\s+coffees\s*\d+\s+roasters/);
  await carousel.getByRole('button', { name: 'Previous slide' }).click();
  await expect(slides.last()).toHaveAttribute('data-motion', 'go', { timeout: 15_000 });
  await still(slides.last());
  await expect(carousel.locator('[data-motion="go"]')).toHaveCount(2);
  await expect(slides.last().getByText('“Something fruity for my V60. What’s the best value right now?”', { exact: true })).toBeVisible();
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

test('the roaster wall is one white band in both themes', async ({ page }) => {
  await page.goto('/');
  const list = page.getByRole('region', { name: 'Roasters' });
  const track = list.locator('[data-drift]');
  const goriffee = list.getByRole('link', { name: 'Goriffee' });

  await expect(track).toHaveCSS('height', '162px');
  await expect(track).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(track).toHaveCSS('border-top-width', '1px');
  await expect(track).toHaveCSS('border-bottom-width', '1px');
  await expect(track.locator('li').first()).toHaveCSS('width', '224px');
  await expect(track.locator('li').first()).toHaveCSS('height', '160px');
  expect(await track.evaluate((ul) => ul.scrollHeight - ul.clientHeight)).toBe(0); // the band only scrolls sideways
  await expect(goriffee.locator('img')).toHaveCSS('width', '152px');
  await expect(goriffee.locator('img')).toHaveCSS('height', '84px');
  await expect(goriffee.locator('span').last()).toHaveCSS('color', 'rgb(16, 41, 31)');
  await expect(goriffee.locator('span').last()).toHaveCSS('font-size', '15px');

  await goriffee.hover();
  await expect(goriffee.locator('span').last()).toHaveCSS('text-decoration-line', 'underline');
  await goriffee.focus();
  await expect(goriffee).toHaveCSS('box-shadow', /rgb\(31, 95, 174\)/);

  await page.getByRole('button', { name: 'Theme: Auto' }).click();
  await page.getByRole('menuitemradio', { name: 'Dark' }).click();
  await expect(track).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(goriffee.locator('span').last()).toHaveCSS('color', 'rgb(16, 41, 31)');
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
