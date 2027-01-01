import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// The rules in src/CLAUDE.md that a machine can check. A failure names the rule and the files that break it.
const files = fs.readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.(astro|tsx?|css)$/.test(f));

test('every page has a Slovak mirror, and the other way round', () => {
  // One page or file for both languages.
  const shared = new Set(['404.astro', 'api/stats.json.ts', 'coffees.json.ts', 'digest.xml.ts', 'llms.txt.ts', 'ai/[list].txt.ts']);
  const pages = files.filter((f) => f.startsWith('pages/')).map((f) => f.slice('pages/'.length));
  const slovak = pages.filter((f) => f.startsWith('sk/')).map((f) => f.slice('sk/'.length)).filter((f) => !shared.has(f));
  const english = pages.filter((f) => !f.startsWith('sk/') && !shared.has(f));
  expect(slovak.sort()).toEqual(english.sort());
});

const rules = [
  { rule: 'asChild loses the classes in .astro: style the link with buttonVariants()', breaks: /\basChild\b/, where: /\.astro$/ },
  { rule: 'stock shadcn motion: use a recipe from styles/transitions.css', breaks: /\banimate-(in|out)\b|\btransition-all\b/, where: /\.(astro|tsx)$/ },
  { rule: 'a half-strength focus ring has too little contrast: use ring-ring', breaks: /\bring-ring\/\d/, where: /./ },
  { rule: 'import cn from the cn package, not from lib/utils', breaks: /from ['"][^'"]*\/lib\/utils['"]/, where: /\.(astro|tsx?)$/ },
  { rule: 'motion comes from transitions.dev, icons from lucide-react', breaks: /\b(from|import)\s*\(?\s*['"](@?gsap|motion|framer-motion|react-icons|@phosphor-icons|@heroicons)\b/, where: /\.(astro|tsx?)$/ },
];
for (const { rule, breaks, where } of rules) {
  test(rule, () => {
    const found = files.filter((f) => where.test(f) && breaks.test(fs.readFileSync(path.join('src', f), 'utf8')));
    expect(found, rule).toEqual([]);
  });
}
