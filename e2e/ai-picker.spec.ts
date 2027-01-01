import { test, expect } from '@playwright/test';

const pages = [
  { lang: 'English', path: '/ai-coffee/', openLabel: 'Open in ChatGPT' },
  { lang: 'Slovak', path: '/sk/ai-coffee/', openLabel: 'Otvoriť v ChatGPT' },
];

for (const { lang, path, openLabel } of pages) {
  test(`${lang} ChatGPT link uses the folded prompt`, async ({ page }) => {
    await page.goto(path);

    const prompt = page.locator('#chatgpt-prompt');
    const foldedText = await prompt.textContent();
    const href = await page.getByRole('link', { name: openLabel }).getAttribute('href');
    expect(foldedText).not.toBeNull();
    expect(href).not.toBeNull();

    const url = new URL(href!, page.url());
    expect(url.origin).toBe('https://chatgpt.com');
    expect(url.pathname).toBe('/');
    expect(url.searchParams.get('hints')).toBe('search');
    expect(url.searchParams.get('q')).toBe(foldedText);

    await page.locator('details summary').click();
    await expect(prompt).toBeVisible();
    await expect(prompt).toHaveText(foldedText!);
  });

  test(`${lang} copy button copies the ChatGPT prompt`, async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto(path);

    const promptText = await page.locator('#chatgpt-prompt').textContent();
    await page.locator('#copy-prompt').click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(promptText);
    await expect(page.locator('#copy-prompt')).toHaveText(lang === 'English' ? 'Copied' : 'Skopírované');
  });

  test(`${lang} copy feedback resets after two seconds and announces once`, async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.clock.install();
    await page.goto(path);

    const copyPrompt = page.locator('#copy-prompt');
    const promptText = await page.locator('#chatgpt-prompt').textContent();
    const copied = lang === 'English' ? 'Copied' : 'Skopírované';
    const copyLabel = lang === 'English' ? 'Copy the prompt' : 'Kopírovať zadanie';
    const status = page.locator('#copy-announcement');
    await expect(status).toHaveCount(1);

    await copyPrompt.click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(promptText);
    await expect(copyPrompt).toHaveText(copied);
    await expect(status).toHaveText(copied);

    const commandButton = page.locator('#copy-command');
    const command = page.locator('#skill-command');
    const commandText = await command.textContent();
    await page.clock.fastForward(2000);
    await commandButton.click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(commandText);
    await expect(commandButton).toHaveText(lang === 'English' ? 'Copied' : 'Skopírované');
    await expect(status).toHaveText(copied);
    await page.clock.fastForward(2000);
    await expect(commandButton).toHaveText(lang === 'English' ? 'Copy command' : 'Kopírovať príkaz');

    await page.locator('details summary').click();
    const iconButton = page.locator('#copy-prompt-icon');
    await iconButton.click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(promptText);
    await expect(iconButton).toHaveAttribute('aria-label', copyLabel);
    await expect(iconButton.locator('[data-check-icon]')).toHaveAttribute('data-active', '');
    await expect(status).toHaveText(copied);
    await page.clock.fastForward(2000);
    await expect(copyPrompt).toHaveText(copyLabel);
    await expect(iconButton.locator('[data-copy-icon]')).toHaveAttribute('data-active', '');
    await expect(iconButton.locator('[data-check-icon]')).not.toHaveAttribute('data-active');
    await expect(status).toBeEmpty();

    await copyPrompt.click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(promptText);
    await expect(copyPrompt).toHaveText(copied);
    await expect(status).toHaveText(copied);
  });

  test(`${lang} prompt code-block copy icon copies only the prompt`, async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto(path);

    await page.locator('details summary').click();
    await expect(page.locator('[data-slot="code-block"]')).toBeVisible();
    await expect(page.locator('[data-slot="code-block-group"]')).toContainText(
      lang === 'English' ? 'Prompt for ChatGPT' : 'Zadanie pre ChatGPT',
    );

    const promptText = await page.locator('#chatgpt-prompt').textContent();
    const iconButton = page.locator('#copy-prompt-icon');
    await iconButton.click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(promptText);
    await expect(iconButton).toHaveAttribute(
      'aria-label',
      lang === 'English' ? 'Copy the prompt' : 'Kopírovať zadanie',
    );
    await expect(page.locator('#copy-announcement')).toHaveText(lang === 'English' ? 'Copied' : 'Skopírované');
    await expect(iconButton.locator('[data-check-icon]')).toHaveAttribute('data-active', '');
  });

  test(`${lang} picker fits 390px and 1440px screens and keeps the skill command`, async ({ page }) => {
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await page.locator('details summary').click();
      await expect(page.locator('[data-slot="code-block"]')).toBeVisible();
      await expect(page.locator('#skill-command')).toHaveText('npx skills add peterhadac/scm');
      await expect(page.getByRole('link', { name: /ChatGPT/ })).toBeVisible();
      const widths = await page.evaluate(() => ({
        document: document.documentElement.scrollWidth,
        body: document.body.scrollWidth,
        viewport: document.documentElement.clientWidth,
      }));
      expect(Math.max(widths.document, widths.body), `${width}px viewport`).toBeLessThanOrEqual(widths.viewport);
    }
  });
}

test('ChatGPT link is present in both server-rendered pages without JavaScript', async ({ browser, page }) => {
  await page.goto('/ai-coffee/');
  const baseURL = test.info().project.use.baseURL;
  if (typeof baseURL !== 'string') throw new Error('Playwright baseURL is not configured');

  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const noScriptPage = await context.newPage();
  for (const { path, openLabel } of pages) {
    await noScriptPage.goto(path);
    const href = await noScriptPage.getByRole('link', { name: openLabel }).getAttribute('href');
    expect(href).toMatch(/^https:\/\/chatgpt\.com\/\?hints=search&q=/);
  }
  await context.close();
});
