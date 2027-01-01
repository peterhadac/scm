// Builds the site from the coffees in e2e/data instead of the last scrape, so that new prices can't
// fail a pull request. The site reads its data from the working directory, as in unit/files.ts.
import { build } from 'astro';
import fs from 'node:fs';

const root = process.cwd();
const dir = 'tmp/e2e';
fs.mkdirSync(`${dir}/data`, { recursive: true });
for (const name of ['roasters.yaml', 'other-roasters.yaml']) fs.copyFileSync(name, `${dir}/${name}`);

// All dates move on so that the last scrape was today: the site warns about old data.
const files = ['products.yaml', 'price_history.csv'].map((name) => ({ name, text: fs.readFileSync(`e2e/data/${name}`, 'utf8') }));
const DAY = /\b20\d\d-\d\d-\d\d\b/g;
const newest = files[0].text.match(DAY)!.sort().at(-1)!;
const shift = Date.parse(new Date().toISOString().slice(0, 10)) - Date.parse(newest);
const move = (day: string) => new Date(Date.parse(day) + shift).toISOString().slice(0, 10);
for (const { name, text } of files) fs.writeFileSync(`${dir}/data/${name}`, text.replace(DAY, move));

process.chdir(dir);
// Build two known finished weeks so archive-page browser tests stay date-independent.
process.env.SCM_E2E_BUILD_DATE = '2027-01-11T00:00:00.000Z';
await build({ root });
