// Draws the homepage carousel's pictures into public/carousel/ from the scenes
// in carousel.html. Run `pnpm carousel` after changing those, and commit them.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from '@playwright/test';

// Astro's own image library, so that it isn't one more dependency.
const sharp = createRequire(require.resolve('astro/package.json'))('sharp');
const three = path.resolve(__dirname, '../node_modules/three');
const fonts = path.resolve(__dirname, '../node_modules/@fontsource-variable/sofia-sans-extra-condensed/files');
const font = path.join(fonts, 'sofia-sans-extra-condensed-latin-wght-normal.woff2');

test.describe.configure({ mode: 'parallel' });

for (const name of ['bags', 'v60', 'cup']) {
  test(name, async ({ page }) => {
    test.setTimeout(180_000);
    // Served from disk: modules don't load from file:// addresses.
    await page.route('http://carousel.test/**', (route) => {
      const { pathname } = new URL(route.request().url());
      return route.fulfill({ path: pathname.startsWith('/three/') ? path.join(three, pathname.slice(7)) : path.join(__dirname, 'carousel.html') });
    });
    await page.goto('http://carousel.test/');
    await page.addStyleTag({
      content: `@font-face { font-family: 'Sofia Sans Extra Condensed'; font-weight: 1 1000; src: url(data:font/woff2;base64,${fs.readFileSync(font, 'base64')}) }`,
    });
    const png = await page.evaluate((scene) => (window as unknown as { draw: (name: string) => Promise<string> }).draw(scene), name);
    fs.mkdirSync('public/carousel', { recursive: true });
    await sharp(Buffer.from(png, 'base64')).trim({ threshold: 8 }).webp({ quality: 84 }).toFile(`public/carousel/${name}.webp`);
  });
}
