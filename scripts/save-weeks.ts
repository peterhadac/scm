// Save each finished ISO week once. Existing files are immutable.
import fs from 'node:fs';
import path from 'node:path';
import { buildDigest, finishedWeeks, type SavedWeek } from '../src/lib/digest';

export function saveWeeks(now = new Date(), root = process.cwd(), weeksDir = 'data/weeks'): string[] {
  const dir = path.join(root, weeksDir);
  fs.mkdirSync(dir, { recursive: true });
  const created: string[] = [];
  const cwd = process.cwd();
  try {
    process.chdir(root);
    for (const week of finishedWeeks(now)) {
      const file = path.join(dir, `${week.key}.json`);
      if (fs.existsSync(file)) continue;
      const digest = buildDigest(new Date(`${week.to}T00:00:00Z`), week.to);
      const saved: SavedWeek = { ...week, ...digest };
      fs.writeFileSync(file, `${JSON.stringify(saved, null, 2)}\n`);
      created.push(file);
    }
  } finally {
    process.chdir(cwd);
  }
  return created;
}

const main = process.argv[1]?.replace(/\\/g, '/').endsWith('/scripts/save-weeks.ts');
if (main) {
  const date = process.env.SCM_WEEK_SAVE_DATE;
  const now = date ? new Date(date) : new Date();
  if (Number.isNaN(now.getTime())) throw new Error(`Invalid SCM_WEEK_SAVE_DATE: ${date}`);
  saveWeeks(now);
}
