import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// Agents act on the docs, so every link, file, command and name in them has to exist.
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { encoding: 'utf8' })
  .split('\n')
  .filter((f) => fs.existsSync(f) && fs.lstatSync(f).isFile());
// Not the skills we copied from others.
const docs = files.filter((f) => f.endsWith('.md') && !f.startsWith('.agents/')).map((name) => ({ name, text: fs.readFileSync(name, 'utf8') }));
const code = files.filter((f) => /\.(astro|css|html|mjs|py|sh|tsx?|ya?ml|json)$/.test(f) && !/^data\/|lock/.test(f)).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
// What stands in `backticks` in running text.
const inline = (text: string) => [...text.replace(/^```.*?^```/gms, '').matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);
const broken = (find: (doc: { name: string; text: string }) => string[]) =>
  docs.flatMap((doc) => [...new Set(find(doc))].map((what) => `${doc.name}: ${what}`));

test('links in the docs lead to a file, and to a heading in it', () => {
  const headings = (text: string) =>
    [...text.matchAll(/^#+ (.*)$/gm)].map((m) => m[1].toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replaceAll(' ', '-'));
  expect(broken(({ name, text }) =>
    [...text.matchAll(/\]\((?!https?:|mailto:)([^)\s]*)\)/g)].map((m) => m[1]).filter((link) => {
      const [file, anchor] = link.split('#');
      const target = file ? path.join(path.dirname(name), file) : name;
      return !fs.existsSync(target) || (anchor && !headings(fs.readFileSync(target, 'utf8')).includes(anchor));
    }),
  )).toEqual([]);
});

test('files named in the docs exist', () => {
  // Also from the doc's own folder or src/, by name alone, and pages such as coffees.json (coffees.json.ts).
  const exists = (file: string, doc: string) =>
    ['', path.dirname(doc), 'src'].some((dir) => fs.existsSync(path.join(dir, file))) || files.some((f) => `/${f}`.includes(`/${file}`));
  expect(broken(({ name, text }) =>
    inline(text).filter((t) => /^[\w./-]+\.(astro|css|csv|html|json|mdx?|mjs|mp4|py|tsx?|ya?ml)$/.test(t) && !t.startsWith('/') && !exists(t, name)),
  )).toEqual([]);
});

test('pnpm scripts, functions and constants named in the docs exist', () => {
  const scripts = [...Object.keys(JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts), 'exec', 'install'];
  expect(broken(({ text }) => [
    ...[...text.matchAll(/\bpnpm ([a-z][\w:-]*)/g)].filter((m) => !scripts.includes(m[1])).map((m) => m[0]),
    ...inline(text).filter((t) => /^\w+\(\)$|^[A-Z][A-Z0-9]*_[A-Z0-9_]+$/.test(t) && !code.includes(t.replace('()', ''))),
  ])).toEqual([]);
});
