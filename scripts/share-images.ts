// Draws the share images into public/share/ with the site's own fonts. Run
// `pnpm share-images` after changing a card in src/lib/share.ts, and commit them.
import fs from 'node:fs';
import { test } from '@playwright/test';
import { buildMapData } from '../src/lib/mapData';
import { SHARE_CARDS } from '../src/lib/share';
import { projectSlovakia } from '../src/lib/slovakia';

const fonts = 'node_modules/@fontsource-variable/sofia-sans-extra-condensed/';
const fontCss = fs
  .readFileSync(`${fonts}wght.css`, 'utf8')
  .replace(/url\(\.\/(\S+?)\)/g, (_, file) => `url(data:font/woff2;base64,${fs.readFileSync(fonts + file, 'base64')})`);
const logo = fs.readFileSync('public/logo-mark.svg', 'utf8');

// Colours and the shape of a plate: Design.md.
const css = `
  ${fontCss}
  * { box-sizing: border-box; margin: 0 }
  body { height: 630px; overflow: hidden; background: #10291f; white-space: nowrap;
    font: 800 104px/1 'Sofia Sans Extra Condensed Variable' }
  div { position: absolute }
  .pole { left: 588px; top: 24px; bottom: 0; width: 24px; background: #e9f1ea }
  .plate { display: flex; align-items: center; color: #10291f; background: #e4ece1; font-weight: 700; width: 744px; height: 112px }
  .right { right: 48px; padding-left: 40px; clip-path: polygon(0 0, calc(100% - 40px) 0, 100% 50%, calc(100% - 40px) 100%, 0 100%) }
  .left { left: 48px; padding-left: 72px; clip-path: polygon(40px 0, 100% 0, 100% 100%, 40px 100%, 0 50%) }
  .title { top: 48px; width: 1104px; height: 216px; background: #ffcd1c; font-weight: 800 }
  .name { left: 48px; bottom: 32px; display: flex; align-items: center; gap: 16px; color: #e9f1ea; font-size: 60px }
  .name svg { width: 64px; height: 64px }
  .home { background: #ffcd1c; color: #10291f }
  .home .name { color: inherit }
  .home h1 { position: absolute; left: 48px; top: 28px; font: inherit; line-height: 0.88 }
  .home svg:not(.name *) { position: absolute; right: 40px; bottom: 8px; width: 540px }
`;

const { outline, project } = projectSlovakia(1200, 600, 4);
const towns = buildMapData()
  .markers.map((m) => ({ at: project(m.lng, m.lat), r: 9 + 3 * Math.sqrt(m.roasters.reduce((n, r) => n + (r.coffeeCount ?? 0), 0)) }))
  .sort((a, b) => b.r - a.r)
  .map(({ at: [x, y], r }) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#ffcd1c" stroke="#10291f" stroke-width="3"/>`)
  .join('');

for (const [name, langs] of Object.entries(SHARE_CARDS)) {
  for (const [lang, [title, ...ways]] of Object.entries(langs)) {
    test(`${name}-${lang}`, async ({ page }) => {
      const hero = `
        <svg viewBox="0 0 1200 600"><path d="${outline}" fill="#10291f"/>${towns}</svg>
        <h1><span data-fit="168 1000">${title}<br>${ways[0]}</span></h1>`;
      const signpost = `
        <div class="pole"></div>
        <div class="plate right title"><span data-fit="208 976">${title}</span></div>
        <div class="plate left" style="top: 280px">${ways[0]}</div>
        <div class="plate right" style="top: 408px">${ways[1]}</div>`;
      await page.setContent(`<html lang="${lang}"><style>${css}</style><body class="${name}">
        ${name === 'home' ? hero : signpost}
        <div class="name">${logo}Slovak Coffee Map</div>`);
      await page.evaluate(async () => {
        await document.fonts.ready;
        // The largest size up to the first number that fits in the second, in px.
        for (const text of document.querySelectorAll<HTMLElement>('[data-fit]')) {
          const [size, width] = text.dataset.fit!.split(' ').map(Number);
          text.style.fontSize = `${Math.min(size, (104 * width) / text.getBoundingClientRect().width)}px`;
        }
      });
      await page.screenshot({ path: `public/share/${name}-${lang}.png` });
    });
  }
}
