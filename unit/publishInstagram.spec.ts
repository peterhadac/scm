import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { postingTime, publish } from '../scripts/publish-instagram';

const folder = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scm-posts-'));
  for (const f of ['weekly-2-b-sk.jpg', 'weekly-1-a-sk.jpg', 'weekly-1-a-en.jpg', 'monthly-3-c-sk.jpg']) fs.writeFileSync(path.join(dir, f), f);
  fs.writeFileSync(path.join(dir, 'weekly-sk.txt'), 'Kávy\n');
  return dir;
};
const instagram = { id: 7, platform: 'instagram', isActive: true };

// A stand-in for BulkPublish that remembers what was sent.
function service({ channels = [instagram], posts = [] as object[], refuse = '' } = {}) {
  const uploaded: string[] = [];
  const created: any[] = [];
  const fake = (async (url: string, init: RequestInit = {}) => {
    const route = `${init.method ?? 'GET'} ${new URL(url).pathname}`;
    if (route === refuse) return new Response('{"error":{"message":"Daily limit","code":"QUOTA_EXCEEDED"}}', { status: 403 });
    if (route === 'GET /api/channels') return Response.json({ channels });
    if (route === 'GET /api/posts') return Response.json({ posts });
    if (route === 'POST /api/media') return Response.json({ file: { id: uploaded.push(((init.body as FormData).get('file') as File).name) } }, { status: 201 });
    if (route === 'POST /api/posts') return Response.json({ id: created.push(JSON.parse(init.body as string)) }, { status: 201 });
    throw new Error(route);
  }) as typeof globalThis.fetch;
  return { fake, uploaded, created };
}
const now = new Date('2027-01-11T06:00:00Z');

test('schedules the Slovak pictures, in order, as one post', async () => {
  const { fake, uploaded, created } = service({ channels: [instagram, { id: 8, platform: 'facebook', isActive: true }] });
  await publish(folder(), 'weekly', 'scheduled', 'key', now, fake);
  expect(uploaded).toEqual(['weekly-1-a-sk.jpg', 'weekly-2-b-sk.jpg']);
  expect(created).toEqual([
    {
      content: 'Kávy',
      mediaFiles: [1, 2],
      channels: [{ channelId: 7 }],
      postTypeOverrides: { instagram: 'carousel' },
      status: 'scheduled',
      scheduledAt: '2027-01-11T17:00:00.000Z',
    },
  ]);
});

test('makes one post a week or month, however the last one was sent', async () => {
  const files = (cadence: string) => ({ mediaFiles: [{ fileName: `${cadence}-1-a-sk.jpg` }] });
  const made = async (post: object, cadence = 'weekly', day = '2027-01-11') => {
    const dir = folder();
    fs.writeFileSync(path.join(dir, 'monthly-4-d-sk.jpg'), '');
    fs.writeFileSync(path.join(dir, 'monthly-sk.txt'), 'Pôvod');
    const { fake, created } = service({ posts: [{ id: 1, status: 'published', createdAt: '2027-01-01T06:00:00Z', ...files(cadence), ...post }] });
    await publish(dir, cadence, 'scheduled', 'key', new Date(`${day}T06:00:00Z`), fake);
    return created.length;
  };
  const monday = { scheduledAt: '2027-01-11T17:00:00Z' };
  expect(await made({ ...monday, status: 'scheduled', content: 'Edited' })).toBe(0);
  expect(await made({ ...monday, status: 'failed', postPlatforms: [{ status: 'unconfirmed' }] })).toBe(0);
  expect(await made({ ...monday, status: 'failed' })).toBe(1);
  expect(await made({ ...monday, status: 'draft' })).toBe(1);
  expect(await made({ ...monday, ...files('monthly') })).toBe(1);
  // A draft published by hand has no time it was scheduled for.
  expect(await made({ scheduledAt: null, publishedAt: '2027-01-12T09:00:00Z' }, 'weekly', '2027-01-13')).toBe(0);
  // Sent late last week, or late this week.
  expect(await made({ publishedAt: '2027-01-08T18:00:00Z' })).toBe(1);
  expect(await made(monday, 'weekly', '2027-01-17')).toBe(0);
  // Sent early this month, or last month.
  expect(await made({ publishedAt: '2027-09-01T17:00:00Z' }, 'monthly', '2027-09-07')).toBe(0);
  expect(await made({ publishedAt: '2027-08-31T17:00:00Z' }, 'monthly', '2027-09-07')).toBe(1);
  // A post it can't recognise stops it.
  await expect(made({ ...monday, mediaFiles: [12, 13] })).rejects.toThrow("doesn't name the pictures");
  await expect(made({ ...monday, mediaFiles: undefined })).rejects.toThrow("doesn't name the pictures");
  await expect(made({ ...monday, mediaFiles: [] })).rejects.toThrow("doesn't name the pictures");
});

test('a late job still posts in the future', () => {
  expect(postingTime(new Date('2027-01-11T18:00:00Z'))).toBe('2027-01-11T18:30:00.000Z');
});

test('stops with the reason, and without the key, when it cannot post', async () => {
  await expect(publish(folder(), 'weekly', 'draft', 'secret', now, service({ channels: [] }).fake)).rejects.toThrow('found 0');
  await expect(publish(folder(), 'monthly', 'draft', 'secret', now, service().fake)).rejects.toThrow('found 1');
  const refused = await publish(folder(), 'weekly', 'draft', 'secret', now, service({ refuse: 'POST /api/posts' }).fake).catch(String);
  expect(refused).toContain('QUOTA_EXCEEDED');
  expect(refused).not.toContain('secret');
});
