import { test, expect, type Locator } from '@playwright/test';

const GROUPS = {
  en: ['Roasted coffee', 'Drinks', 'Brew methods', 'Knowledge base'],
  sk: ['Pražená káva', 'Nápoje', 'Spôsoby prípravy', 'Všetko o káve'],
} as const;

function route(lang: 'en' | 'sk', path: string) {
  return `${lang === 'sk' ? '/sk' : ''}${path}`;
}

async function expectInsideViewport(locator: Locator, height: number) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(height);
}

test('the menu keeps every group and the open group in view', async ({ page }) => {
  for (const [width, height] of [[1280, 720], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    for (const lang of ['en', 'sk'] as const) {
      await page.goto(route(lang, '/'));
      await page.getByRole('button', { name: 'Menu', exact: true }).click();

      const menu = page.getByRole('dialog');
      expect((await menu.boundingBox())?.width).toBeCloseTo(Math.min(width, 416), 1);
      const nav = menu.getByRole('navigation', { name: 'Menu' });
      const triggers = GROUPS[lang].map((label) => nav.getByRole('button', { name: label, exact: true }));

      for (const [index, label] of GROUPS[lang].entries()) {
        await triggers[index].click();
        await expect(triggers[index]).toHaveAttribute('aria-expanded', 'true');
        await page.waitForTimeout(300);

        for (const trigger of triggers) await expectInsideViewport(trigger, height);
        const links = nav.getByRole('region', { name: label }).getByRole('link');
        for (const link of await links.all()) await expectInsideViewport(link, height);
      }
    }
  }
});

test('the current page opens its group, while the homepage and page links do not', async ({ page }) => {
  const cases = [
    ['/', undefined],
    ['/this-week/', undefined],
    ['/ai-coffee/', undefined],
    ['/map/', undefined],
    ['/about-data/', undefined],
    ['/coffees/', 'Roasted coffee'],
    ['/origins/ethiopia/', 'Roasted coffee'],
    ['/drinks/', 'Drinks'],
    ['/brew-methods/v60/', 'Brew methods'],
    ['/knowledge/brewing/', 'Knowledge base'],
  ] as const;

  for (const lang of ['en', 'sk'] as const) {
    for (const [path, openGroup] of cases) {
      await page.goto(route(lang, path));
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      const nav = page.getByRole('navigation', { name: 'Menu' });

      const openGroupIndex = openGroup ? GROUPS.en.indexOf(openGroup) : -1;
      for (const [index, label] of GROUPS[lang].entries()) {
        await expect(nav.getByRole('button', { name: label, exact: true }))
          .toHaveAttribute('aria-expanded', index === openGroupIndex ? 'true' : 'false');
      }

      await page.keyboard.press('Escape');
    }
  }
});

test('the plate behind the current page is not cut off at the sides', async ({ page }) => {
  await page.goto('/knowledge/brewing/');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  const link = page.getByRole('navigation', { name: 'Menu' }).locator('a[aria-current="page"]');
  await expect(link).toBeVisible();
  const room = await link.evaluate((el) => {
    const clip = el.closest('[data-slot="accordion-content"]')!.firstElementChild!.getBoundingClientRect();
    const plate = el.getBoundingClientRect();
    return Math.min(plate.left - clip.left, clip.right - plate.right);
  });
  expect(room).toBeGreaterThanOrEqual(3); // the focus ring is 3 px wide
});

test('menu groups work with the keyboard and return focus after Escape', async ({ page }) => {
  await page.goto('/sk/');
  const menuButton = page.getByRole('button', { name: 'Menu', exact: true });
  await menuButton.click();
  const menu = page.getByRole('dialog');
  const nav = menu.getByRole('navigation', { name: 'Menu' });
  const [roastedCoffee, drinks] = GROUPS.sk.map((label) => nav.getByRole('button', { name: label, exact: true }));

  await roastedCoffee.focus();
  await page.keyboard.press('Enter');
  await expect(roastedCoffee).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Enter');
  await expect(roastedCoffee).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Tab');
  await expect(drinks).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(drinks).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Tab');
  await expect(nav.getByRole('region', { name: GROUPS.sk[1] }).getByRole('link').first()).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(menuButton).toBeFocused();
});

test('the menu and accordion do not move with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();

  const menu = page.getByRole('dialog');
  const sheetDuration = await menu.evaluate((el) => Number.parseFloat(getComputedStyle(el).animationDuration));
  expect(sheetDuration).toBeLessThan(0.001);

  const trigger = menu.getByRole('navigation', { name: 'Menu' })
    .getByRole('button', { name: GROUPS.en[0], exact: true });
  await trigger.click();
  const content = menu.getByRole('region', { name: GROUPS.en[0] });
  const accordionDuration = await content.evaluate((el) => Number.parseFloat(getComputedStyle(el).transitionDuration));
  expect(accordionDuration).toBeLessThan(0.001);
});
