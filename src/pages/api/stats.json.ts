import type { APIRoute } from 'astro';
import { buildStats } from '../../lib/stats';

export const GET: APIRoute = async () =>
  new Response(JSON.stringify(buildStats()), {
    headers: { 'Content-Type': 'application/json' },
  });
