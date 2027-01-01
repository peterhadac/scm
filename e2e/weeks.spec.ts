import { expect, test } from '@playwright/test';

// The weeks here are made up, in e2e/data/weeks. After a scrape the site has the real ones instead.
test.skip(process.env.GITHUB_EVENT_NAME === 'workflow_run', 'built from the real weeks');

const pages = [
  { path: '/week/2026-53/', title: 'Week 53/2026', date: '28 Dec 2026', feed: '/digest.xml', language: 'en', next: 'Week 1/2027' },
  { path: '/sk/week/2026-53/', title: 'Týždeň 53/2026', date: '28. 12. 2026', feed: '/sk/digest.xml', language: 'sk', next: 'Týždeň 1/2027' },
  { path: '/week/2027-1/', title: 'Week 1/2027', date: '4 Jan 2027', feed: '/digest.xml', language: 'en', previous: 'Week 53/2026' },
  { path: '/sk/week/2027-1/', title: 'Týždeň 1/2027', date: '4. 1. 2027', feed: '/sk/digest.xml', language: 'sk', previous: 'Týždeň 53/2026' },
];

test('finished-week pages work in both languages on phone and desktop', async ({ page }) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const archive of pages) {
      await page.goto(archive.path);
      await expect(page.locator('main h1')).toHaveText(archive.title);
      await expect(page.locator('main')).toContainText(archive.date);
      if (archive.title === 'Week 1/2027' || archive.title === 'Týždeň 1/2027') {
        await expect(page.locator('main')).toContainText(archive.language === 'en' ? 'No changes' : 'Bez zmien');
      }
      if (archive.path.endsWith('/2026-53/')) {
        for (const name of ['Saved Blend', 'New Kenya']) await expect(page.locator('main')).toContainText(name);
      }
      const navigation = page.getByRole('navigation', { name: archive.language === 'en' ? 'Week navigation' : 'Navigácia týždňov' });
      await expect(navigation.getByRole('link', { name: archive.language === 'en' ? 'This week' : 'Tento týždeň' }))
        .toHaveAttribute('href', archive.language === 'en' ? '/this-week/' : '/sk/this-week/');
      if (archive.next) {
        await expect(navigation.getByRole('link', { name: new RegExp(archive.next) })).toBeVisible();
      }
      if (archive.previous) {
        await expect(navigation.getByRole('link', { name: new RegExp(archive.previous) })).toBeVisible();
      }
    }
  }
});

test('weekly feeds and page discovery stay localized', async ({ page }) => {
  for (const archive of pages) {
    await page.goto(archive.language === 'en' ? '/this-week/' : '/sk/this-week/');
    await expect(page.getByRole('link', { name: /one message a week|jedna správa týždenne/ }))
      .toHaveAttribute('href', archive.feed);
    await expect(page.locator('head link[rel="alternate"][type="application/rss+xml"]'))
      .toHaveAttribute('href', archive.feed);
    if (archive.title === 'Week 53/2026') {
      await expect(page.getByRole('link', { name: 'Last finished week: Week 1/2027' }))
        .toHaveAttribute('href', '/week/2027-1/');
    }
    if (archive.title === 'Týždeň 53/2026') {
      await expect(page.getByRole('link', { name: 'Posledný dokončený týždeň: Týždeň 1/2027' }))
        .toHaveAttribute('href', '/sk/week/2027-1/');
    }
  }

  const sitemap = await page.request.get('/sitemap-0.xml');
  expect(sitemap.ok()).toBeTruthy();
  const xml = await sitemap.text();
  expect(xml).toContain('/week/2026-53/');
  expect(xml).toContain('/week/2027-1/');
  expect(xml).toContain('/sk/week/2026-53/');
  expect(xml).toContain('/sk/week/2027-1/');
});
