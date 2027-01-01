// RSS feed of finished weekly digests. Prerendered at build time like the rest
// of the static site.
import type { APIRoute } from 'astro';
import { digestBuildDate } from '../lib/digest';
import { buildDigestFeed } from '../lib/digestFeed';

export const GET: APIRoute = ({ site }) => {
  if (!site) throw new Error('Astro site URL is required to build the English RSS feed.');
  return new Response(buildDigestFeed('en', digestBuildDate(), site, import.meta.env.BASE_URL.replace(/\/$/, '')), {
    headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' },
  });
};
