// RSS feed of the weekly digest (issue #55): one item per price drop and
// new arrival from the last seven days. Buttondown/feed readers can consume
// this directly, so the digest is subscribable before any newsletter
// infrastructure exists. Prerendered at build time like the rest of the
// static site.
import type { APIRoute } from 'astro';
import { buildDigest } from '../lib/digest';
import { variantLabel } from '../lib/coffees';

function esc(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export const GET: APIRoute = ({ site }) => {
  const digest = buildDigest();
  const pageUrl = new URL(`${import.meta.env.BASE_URL.replace(/\/$/, '')}/this-week/`, site).href;

  const items: string[] = [];
  for (const d of digest.drops) {
    const label = variantLabel(d.row.variant);
    const weightText = `${d.row.weight_g} g${label ? `, ${label}` : ''}`;
    items.push(`    <item>
      <title>${esc(`↓ ${d.row.name} (${d.row.roaster}) — €${d.row.price.toFixed(2)}, was €${d.prevPrice.toFixed(2)}`)}</title>
      <link>${esc(d.row.url)}</link>
      <guid isPermaLink="false">${esc(`${d.row.url}|${d.row.weight_g}|${d.row.variant ?? ''}|${d.date}`)}</guid>
      <pubDate>${new Date(d.date).toUTCString()}</pubDate>
      <description>${esc(`${d.row.name} (${d.row.roaster}, ${weightText}) dropped from €${d.prevPrice.toFixed(2)} to €${d.row.price.toFixed(2)}.`)}</description>
    </item>`);
  }
  if (!digest.isBaseline) {
    for (const { row: c, date } of digest.newCoffees) {
      const label = variantLabel(c.variant);
      const weightText = `${c.weight_g} g${label ? `, ${label}` : ''}`;
      items.push(`    <item>
      <title>${esc(`NEW: ${c.name} (${c.roaster}) — €${c.price.toFixed(2)} / ${c.weight_g} g`)}</title>
      <link>${esc(c.url)}</link>
      <guid isPermaLink="false">${esc(`${c.url}|new|${date}`)}</guid>
      <pubDate>${new Date(date).toUTCString()}</pubDate>
      <description>${esc(`${c.name} by ${c.roaster} is newly listed at €${c.price.toFixed(2)} for ${weightText} (${c.origin}${c.process ? `, ${c.process}` : ''}, ${c.roast_type ?? 'roast not stated'}).`)}</description>
    </item>`);
    }
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Slovak Coffee Map — weekly changes</title>
    <link>${esc(pageUrl)}</link>
    <description>New coffees and price drops across Slovak roasters, from the last seven days.</description>
    <language>en</language>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
${items.join('\n')}
  </channel>
</rss>
`;
  return new Response(xml, {
    headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' },
  });
};
