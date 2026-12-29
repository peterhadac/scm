// `pnpm instagram:weekly` and `:monthly` draw the posts of src/lib/instagram.ts, in both languages, into
// instagram/<date>/: JPEGs (the only format Instagram's API takes) in the order to post them, and a caption for all.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { test } from '@playwright/test';
import { buildPosts, captionFor, flag, readPast, trendDay, type Post } from '../src/lib/instagram';
import { countryOutline } from '../src/lib/originsMap';
import { withFiles } from '../unit/files';
import { fontCss } from './fonts';

test.use({ viewport: { width: 1080, height: 1350 } });

const host = fs.readFileSync('public/CNAME', 'utf8').trim();
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1e8 });

// The catalogue as it was committed on that day.
function catalogueOn(day: string | null) {
  if (!day) return undefined;
  const commit = git('rev-list', '-1', `--before=${day}T23:59:59Z`, 'HEAD', '--', 'data/products.yaml').trim();
  if (!commit) throw new Error(`No data from ${day}: this needs the full git history.`);
  const files = {
    'roasters.yaml': fs.readFileSync('roasters.yaml', 'utf8'),
    'data/products.yaml': git('show', `${commit}:data/products.yaml`),
  };
  return withFiles(files, readPast);
}
const past = { weekly: catalogueOn(trendDay('weekly')), monthly: catalogueOn(trendDay('monthly')) };

const logo = fs.readFileSync('public/logo-mark.svg', 'utf8');
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

// Colours and the shape of a plate: Design.md.
const css = `
  ${fontCss('sofia-sans')}
  ${fontCss('sofia-sans-extra-condensed')}
  * { box-sizing: border-box; margin: 0 }
  body { width: 1080px; height: 1350px; overflow: hidden; display: flex; flex-direction: column;
    background: #f4f7f2; color: #10291f; font: 500 26px/1.2 'Sofia Sans Variable' }
  h1, .rank, .value, .name, footer { font-family: 'Sofia Sans Extra Condensed Variable' }
  header { padding: 48px 48px 24px 0 }
  h1 { height: 152px; padding: 0 72px 0 48px; display: flex; align-items: center; background: #ffcd1c; white-space: nowrap; word-spacing: 0.06em;
    font-weight: 800; font-size: 128px; line-height: 1; clip-path: polygon(0 0, calc(100% - 56px) 0, 100% 50%, calc(100% - 56px) 100%, 0 100%) }
  header p { padding: 24px 0 0 48px; font-size: 32px }
  main { flex: 1; min-height: 0; padding: 0 48px 24px }
  footer { height: 112px; padding: 0 48px; display: flex; align-items: center; gap: 16px; background: #10291f; color: #e9f1ea;
    font-weight: 800; font-size: 48px }
  footer svg { width: 56px; height: 56px }
  footer span { margin-left: auto }
  ol { height: 100%; padding: 0; list-style: none; display: grid; grid-auto-flow: column; column-gap: 32px }
  li { position: relative; min-width: 0; display: flex; align-items: center; gap: 16px; border-bottom: 2px solid #e4ece1; white-space: nowrap }
  .bar { position: absolute; left: 48px; top: 4px; bottom: 4px; background: #dbe6d7 }
  li > :not(.bar) { position: relative }
  .rank { flex: none; width: 32px; text-align: right; font-weight: 700; font-size: 34px; color: #4b6057 }
  .flag { flex: none; font-size: 34px; padding-left: 8px }
  .name { font-weight: 700; font-size: 40px; overflow: hidden; text-overflow: ellipsis }
  .detail { flex: none; color: #3b5147; margin-left: auto }
  .value { flex: none; margin-left: auto; font-weight: 800; font-size: 42px; font-variant-numeric: tabular-nums }
  .trend { flex: none; width: 88px; text-align: right; font-weight: 700; font-size: 26px; font-variant-numeric: tabular-nums }
  .two.trends li { gap: 8px }
  .two.trends .name { font-size: 37px }
  .two .trend { width: 52px }
  .detail + .value { margin-left: 0; min-width: 96px; text-align: right }
  svg.wheel { display: block; width: 1080px; height: 100%; margin-left: -48px }
`;

function list({ rows }: Post) {
  const columns = rows.some((r) => r.detail) ? 1 : 2;
  const most = Math.max(...rows.map((r) => r.amount));
  const trends = rows.some((r) => r.trend);
  const items = rows.map(
    (r, i) => `<li>
      ${r.detail ? '' : `<div class="bar" style="width: calc((100% - 48px) * ${r.amount / most})"></div>`}
      <span class="rank">${i + 1}</span><span class="flag">${flag(r.origin)}</span><span class="name">${escape(r.name)}</span>
      ${r.detail ? `<span class="detail">${escape(r.detail)}</span>` : ''}<span class="value">${r.value}</span>${trends ? `<span class="trend">${r.trend ?? ''}</span>` : ''}</li>`,
  );
  return `<ol class="${columns === 2 ? 'two' : ''} ${trends ? 'trends' : ''}" style="grid-template: repeat(${Math.ceil(rows.length / columns)}, minmax(0, 1fr)) / repeat(${columns}, minmax(0, 1fr))">${items.join('')}</ol>`;
}

// A cup from above, cut into one slice per country: the darker the coffee, the dearer.
function wheel({ rows }: Post) {
  // Room for a third line of text above and below.
  const R = rows.some((r) => r.trend) ? 312 : 336;
  const [cheapest, dearest] = [rows[0].amount, rows.at(-1)!.amount];
  const at = (turn: number, r: number) => [Math.sin(turn * 2 * Math.PI) * r, -Math.cos(turn * 2 * Math.PI) * r];
  const slices = rows.map((row, i) => {
    const dark = ((row.amount - cheapest) / (dearest - cheapest || 1)) * 100;
    const mid = (i + 0.5) / rows.length;
    const [x, y] = at(mid, R * 0.73);
    const [lx, ly] = at(mid, R + 56);
    const [tx, ty] = at(mid, R + 44);
    const size = 92;
    const anchor = Math.abs(lx) < 120 ? 'middle' : lx > 0 ? 'start' : 'end';
    // Above and below the cup the two lines grow away from it.
    const top = ly - 8 + (anchor === 'middle' ? (ly > 0 ? 40 : row.trend ? -68 : -32) : row.trend && ly < 0 ? -28 : 0);
    return `
      <path d="M0 0L${at(i / rows.length, R)}A${R} ${R} 0 0 1 ${at((i + 1) / rows.length, R)}Z" stroke="#fffdf8" stroke-width="5"
        style="fill: color-mix(in oklab, #2a1710 ${dark}%, #9a6540)"/>
      <path transform="translate(${x - size / 2} ${y - size / 2})" d="${countryOutline(row.origin, size, size) ?? ''}" fill="#fffdf8"/>
      <path d="M${at(mid, R + 24)}L${tx} ${ty}" stroke="#10291f" stroke-width="3"/>
      <text x="${lx}" y="${top}" text-anchor="${anchor}" class="name">${escape(row.name)}</text>
      <text x="${lx}" y="${top + 44}" text-anchor="${anchor}" class="value">${flag(row.origin)} ${row.value}</text>
      ${row.trend ? `<text x="${lx}" y="${top + 80}" text-anchor="${anchor}" class="trend">${row.trend}</text>` : ''}`;
  });
  return `<svg class="wheel" viewBox="-540 -480 1080 960" fill="#10291f">
    <circle r="${R + 22}" fill="#fffdf8" stroke="#c9d6c6" stroke-width="4"/>${slices.join('')}</svg>`;
}

const folder = `instagram/${new Date().toISOString().slice(0, 10)}`;

for (const lang of ['sk', 'en'] as const) {
  const posts = buildPosts(lang, Date.now(), past);
  for (const cadence of ['weekly', 'monthly'] as const) {
    test(`${cadence} caption-${lang}`, () => {
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(`${folder}/${cadence}-${lang}.txt`, captionFor(posts.filter((p) => p.cadence === cadence), lang, host));
    });
  }
  for (const [i, post] of posts.entries()) {
    test(`${post.cadence} ${post.slug}-${lang}`, async ({ page }) => {
      await page.setContent(`<html lang="${lang}"><style>${css}</style><body>
        <header><h1><span>${post.title}</span></h1><p>${post.subtitle}</p></header>
        <main>${post.shape === 'wheel' ? wheel(post) : list(post)}</main>
        <footer>${logo}Slovak Coffee Map<span>${host}</span></footer>`);
      await page.evaluate(async () => {
        await document.fonts.ready;
        const title = document.querySelector('h1')!;
        const width = title.firstElementChild!.getBoundingClientRect().width;
        title.style.fontSize = `${Math.min(128, (128 * (title.clientWidth - 120)) / width)}px`;
      });
      await page.screenshot({ path: `${folder}/${post.cadence}-${i + 1}-${post.slug}-${lang}.jpg`, type: 'jpeg', quality: 95 });
    });
  }
}
