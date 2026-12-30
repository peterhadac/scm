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

interface SentPost {
  id: number;
  status: string;
  createdAt: string;
  scheduledAt?: string | null;
  publishedAt?: string | null;
  mediaFiles?: { fileName: string }[];
  postPlatforms?: { status: string }[];
}

// The Monday of this week, or the 1st of this month.
function periodStart(cadence: string, now: Date): number {
  const day = new Date(postingTime(now).slice(0, 10));
  if (cadence === 'monthly') return day.setUTCDate(1);
  return day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
}

// Told by the pictures' names, not the caption: that changes with the day's data, or when someone edits it.
function isThisPeriodsPost(post: SentPost, cadence: string, now: Date): boolean {
  // "unconfirmed": it may be on Instagram although BulkPublish got no answer.
  const mayBeLive = !['draft', 'failed'].includes(post.status) || post.postPlatforms?.some((p) => p.status === 'unconfirmed');
  if (!mayBeLive || Date.parse(post.publishedAt ?? post.scheduledAt ?? post.createdAt) < periodStart(cadence, now)) return false;
  // Better no post than two.
  if (!post.mediaFiles?.length || !post.mediaFiles.every((f) => typeof f?.fileName === 'string')) {
    throw new Error(`BulkPublish doesn't name the pictures of post ${post.id}, so it can't be told whether it is this one`);
  }
  return post.mediaFiles.some((f) => f.fileName.startsWith(`${cadence}-`));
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

  const { posts } = await call(`/posts?channelId=${instagram[0].id}&limit=50`);
  if (posts.some((p: SentPost) => isThisPeriodsPost(p, cadence, now))) return 'already there';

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
