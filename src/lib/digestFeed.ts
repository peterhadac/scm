import { buildDigest, changesByCoffee, finishedWeeks } from './digest';
import { formatEur, skCount, type Lang } from './i18n';

function escapeXml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function newCoffeeCount(count: number, lang: Lang): string {
  if (lang === 'en') return `${count} new coffee${count === 1 ? '' : 's'}`;
  return `${count} ${skCount(count, 'nová káva', 'nové kávy', 'nových káv')}`;
}

function weeklyTitle(week: { week: number; year: number }, digest: ReturnType<typeof buildDigest>, lang: Lang): string {
  const drops = changesByCoffee(digest.drops).length;
  const newCoffees = digest.newCoffees.length;
  const parts = [
    newCoffees > 0 && newCoffeeCount(newCoffees, lang),
    drops > 0 && (lang === 'en' ? `${drops} cheaper` : `${drops} zlacnelo`),
  ].filter(Boolean);
  const label = lang === 'en' ? `Week ${week.week}/${week.year}` : `Týždeň ${week.week}/${week.year}`;
  return `${label}: ${parts.length > 0 ? parts.join(', ') : lang === 'en' ? 'no changes' : 'bez zmien'}`;
}

function biggestDrop(digest: ReturnType<typeof buildDigest>, lang: Lang): string | undefined {
  const largest = digest.drops.reduce<(typeof digest.drops)[number] | undefined>(
    (best, change) => (!best || change.prevPrice - change.row.price > best.prevPrice - best.row.price ? change : best),
    undefined,
  );
  if (!largest) return undefined;
  const label = lang === 'en' ? 'Biggest drop' : 'Najväčšia zľava';
  return `${label}: ${largest.row.name} (${largest.row.roaster}), ${formatEur(largest.prevPrice, lang)} → ${formatEur(largest.row.price, lang)}`;
}

export function buildDigestFeed(lang: Lang, now: Date, site: URL, base = ''): string {
  const locale = lang === 'sk' ? '/sk' : '';
  const pageUrl = new URL(`${base}${locale}/this-week/`, site).href;
  const weeks = finishedWeeks(now).slice(-10).reverse();
  const items = weeks.map((week) => {
    const digest = buildDigest(new Date(`${week.to}T00:00:00Z`), { includeDelisted: true });
    const title = weeklyTitle(week, digest, lang);
    const description = biggestDrop(digest, lang);
    const page = new URL(`${base}${locale}/week/${week.key}/`, site).href;
    const mondayAfter = new Date(Date.parse(`${week.from}T00:00:00Z`) + 7 * 24 * 60 * 60 * 1000);
    return `    <item>
      <title>${escapeXml(title)}</title>
      <link>${escapeXml(page)}</link>
      <guid isPermaLink="false">${escapeXml(`week-${week.key}`)}</guid>
      <pubDate>${mondayAfter.toUTCString()}</pubDate>
      ${description ? `<description>${escapeXml(description)}</description>` : ''}
    </item>`;
  });
  const title = lang === 'en' ? 'Slovak Coffee Map — weekly changes' : 'Slovak Coffee Map — týždenné zmeny';
  const description =
    lang === 'en' ? 'One message a week with price changes across Slovak roasters.' : 'Jedna správa týždenne o zmenách cien u slovenských pražiarní.';
  const language = lang === 'en' ? 'en' : 'sk';

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${escapeXml(title)}</title>
    <link>${escapeXml(pageUrl)}</link>
    <description>${escapeXml(description)}</description>
    <language>${language}</language>
    <lastBuildDate>${now.toUTCString()}</lastBuildDate>
${items.join('\n')}
  </channel>
</rss>
`;
}
