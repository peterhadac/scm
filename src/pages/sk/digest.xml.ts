import type { APIRoute } from 'astro';
import { digestBuildDate } from '../../lib/digest';
import { buildDigestFeed } from '../../lib/digestFeed';

export const GET: APIRoute = ({ site }) => {
  if (!site) throw new Error('Astro site URL is required to build the Slovak RSS feed.');
  return new Response(buildDigestFeed('sk', digestBuildDate(), site, import.meta.env.BASE_URL.replace(/\/$/, '')), {
    headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' },
  });
};
