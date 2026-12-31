// Draws the small pictures on the Drinks and Brew methods pages into
// public/drawings/: each recipe's own 3D drawing, finished, for both themes.
// Run `pnpm build` and `pnpm preview --host 127.0.0.1 --port <a free port>`, then
// `E2E_PORT=<that port> pnpm drawings` after changing src/lib/recipeScene.ts, and commit them.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { DRINKS } from '../src/lib/drinks';
import { RECIPES } from '../src/lib/recipes';

// Astro's own image library, so that it isn't one more dependency.
const sharp = createRequire(require.resolve('astro/package.json'))('sharp');

const pages = [...Object.keys(DRINKS).map((slug) => ['drinks', slug]), ...Object.keys(RECIPES).map((slug) => ['brew-methods', slug])];

for (const theme of ['light', 'dark'] as const) {
  for (const [section, slug] of pages) {
    test(`${section} ${slug} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.goto(`http://127.0.0.1:${process.env.E2E_PORT ?? 4321}/${section}/${slug}/`);
      const canvas = page.locator('[data-stage] canvas');
      await expect.poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.width === c.clientWidth)).toBe(true);
      await page.locator('[data-build] li').last().evaluate((li) => li.scrollIntoView({ block: 'start' }));
      await page.addStyleTag({ content: 'html, body, [data-stage] { background: none !important } body * { visibility: hidden } [data-stage] canvas { visibility: visible }' });
      await page.waitForTimeout(500);
      const shot = await canvas.screenshot({ omitBackground: true });
      fs.mkdirSync('public/drawings', { recursive: true });
      const name = `${section === 'drinks' ? 'drink' : 'brew'}-${slug}-${theme}.webp`;
      await sharp(shot).trim({ threshold: 2 }).resize({ width: 160, height: 160, fit: 'inside' }).webp({ quality: 85 }).toFile(`public/drawings/${name}`);
    });
  }
}
