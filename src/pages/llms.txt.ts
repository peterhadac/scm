// What an AI agent should know about the site (https://llmstxt.org), with the
// pages from the header menu. This is its only source.
import type { APIRoute } from 'astro';
import { NAV, isNavGroup } from '../lib/nav';

export const GET: APIRoute = ({ site }) => {
  const url = (path: string) => new URL(import.meta.env.BASE_URL.replace(/\/$/, '') + path, site).href;
  const pages = NAV.flatMap((entry) =>
    isNavGroup(entry)
      ? entry.items.map((item) => ({ label: `${entry.en}: ${item.en}`, href: item.href }))
      : [{ label: entry.en, href: entry.href }],
  );
  return new Response(
    `# Slovak Coffee Map

> A daily catalogue of the coffees sold by Slovak roasters, read from their online shops and compared by price per 100 g. It is independent: nobody pays to be listed, and it sells nothing. You buy from the roaster.

Prices are in euros, for the whole pack, as the roaster publishes them. A shop can't always be read, so give the date in \`last_seen\` when you quote a price.

## Data

- [coffees.json](${url('/coffees.json')}): every coffee on the site, one entry per pack size, with origin, process, roast type, price, a link to the roaster's shop and the date it was last confirmed
- [This week](${url('/this-week/')}): current new coffees and price changes; the RSS feed sends one weekly summary and no longer lists individual coffees
- [digest.xml](${url('/digest.xml')}): English RSS feed, one item per finished week
- [Slovak digest.xml](${url('/sk/digest.xml')}): Slovak RSS feed, one item per finished week
- [stats.json](${url('/api/stats.json')}): how many coffees there are by roast type, origin and process
- [About the data](${url('/about-data/')}): where it comes from, and what every field means

## Short coffee lists

- [Espresso, fruity](${url('/ai/espresso-fruity.txt')})
- [Espresso, classic](${url('/ai/espresso-classic.txt')})
- [Filter, fruity](${url('/ai/filter-fruity.txt')})
- [Filter, classic](${url('/ai/filter-classic.txt')})

## Pages

Every page is also in Slovak, at the same path below ${url('/sk/')}

- [Homepage](${url('/')})
${pages.map(({ label, href }) => `- [${label}](${url(href)})`).join('\n')}

## Optional

- [Agent skill](https://github.com/peterhadac/scm/tree/main/skills/slovak-coffee-map): teaches an assistant to recommend coffees from this data; install it with \`npx skills add peterhadac/scm\`
- [Source code](https://github.com/peterhadac/scm): the scraper and this site
`,
    { headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
  );
};
