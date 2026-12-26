import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Runs `read` in a temporary folder holding only `files`: the data layer
// finds roasters.yaml and data/ from the working directory.
export function withFiles<T>(files: Record<string, string>, read: () => T): T {
  const home = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scm-unit-'));
  try {
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), text);
    }
    process.chdir(dir);
    return read();
  } finally {
    process.chdir(home);
    fs.rmSync(dir, { recursive: true });
  }
}

// The two files flattenProducts() reads, for one roaster. JSON is valid YAML.
export const catalogue = (products: object[]) => ({
  'roasters.yaml': JSON.stringify({ roasters: [{ slug: 'goriffee', name: 'Goriffee' }] }),
  'data/products.yaml': JSON.stringify({ goriffee: products }),
});

export const product = (over: object = {}) => ({
  status: 'ok',
  name: 'Kenya AA',
  url: 'https://shop.sk/kenya',
  origin: 'Kenya',
  process: 'washed',
  roast_type: 'filter',
  last_seen: '2026-03-10',
  packaging: [{ weight_g: 250, price: 10 }],
  ...over,
});
