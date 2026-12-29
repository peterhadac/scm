// node scripts/publish-instagram.ts weekly|monthly draft|scheduled
// Hands today's Slovak pictures from `pnpm instagram:*` to BulkPublish, as one Instagram post.
// API: https://app.bulkpublish.com/docs. Node runs this file as it is, so it imports nothing of ours.
import fs from 'node:fs';

const API = 'https://app.bulkpublish.com/api';

// In the evening in Slovakia: leaves time to look at the post in BulkPublish first.
export function postingTime(now: Date): string {
  const evening = Date.parse(`${now.toISOString().slice(0, 10)}T17:00:00Z`);
  // GitHub can start the job hours late.
  return new Date(Math.max(evening, now.getTime() + 30 * 60_000)).toISOString();
}

export async function publish(folder: string, cadence: string, status: string, key: string, now = new Date(), fetch = globalThis.fetch) {
  const call = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(API + path, { ...init, headers: { ...init.headers, Authorization: `Bearer ${key}` } });
    const text = await response.text();
    if (!response.ok) throw new Error(`BulkPublish ${init.method ?? 'GET'} ${path}: ${response.status} ${text.slice(0, 500)}`);
    return JSON.parse(text);
  };

  const pictures = fs.readdirSync(folder).filter((f) => f.startsWith(`${cadence}-`) && f.endsWith('-sk.jpg')).sort();
  if (pictures.length < 2) throw new Error(`Expected at least 2 ${cadence} pictures in ${folder}, found ${pictures.length}`);
  const content = fs.readFileSync(`${folder}/${cadence}-sk.txt`, 'utf8').trim();

  const { channels } = await call('/channels');
  const instagram = channels.filter((c: { platform: string; isActive: boolean }) => c.platform === 'instagram' && c.isActive);
  if (instagram.length !== 1) throw new Error(`Expected one connected Instagram account in BulkPublish, found ${instagram.length}`);

  // The caption holds the day of the data, so the same one again means this job was run again.
  const { posts } = await call(`/posts?channelId=${instagram[0].id}&limit=50`);
  if (posts.some((p: { content: string; status: string }) => p.content.trim() === content && p.status !== 'failed' && p.status !== 'draft')) {
    return 'already there';
  }

  const mediaFiles: number[] = [];
  for (const picture of pictures) {
    const body = new FormData();
    body.append('file', new Blob([fs.readFileSync(`${folder}/${picture}`)], { type: 'image/jpeg' }), picture);
    mediaFiles.push((await call('/media', { method: 'POST', body })).file.id);
  }
  await call('/posts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      content,
      mediaFiles,
      channels: [{ channelId: instagram[0].id }],
      postTypeOverrides: { instagram: 'carousel' },
      status,
      ...(status === 'scheduled' && { scheduledAt: postingTime(now) }),
    }),
  });
  return status === 'scheduled' ? `scheduled for ${postingTime(now)}` : 'saved as a draft';
}

// Not when a test imports it.
if (process.argv[1]?.endsWith('publish-instagram.ts')) {
  const [cadence, status] = process.argv.slice(2);
  const key = process.env.BULKPUBLISH_API_KEY;
  if (!['weekly', 'monthly'].includes(cadence) || !['draft', 'scheduled'].includes(status)) throw new Error('Usage: publish-instagram.ts weekly|monthly draft|scheduled');
  if (!key) throw new Error('BULKPUBLISH_API_KEY is not set');
  const day = fs.readdirSync('instagram').filter((d) => /^\d{4}-\d\d-\d\d$/.test(d)).sort().at(-1);
  publish(`instagram/${day}`, cadence, status, key).then((result) => console.log(`${cadence} post: ${result}`));
}
