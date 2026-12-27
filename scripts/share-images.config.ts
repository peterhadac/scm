import { defineConfig } from '@playwright/test';

// `pnpm share-images`: Playwright's runner, because it reads TypeScript and has
// the browser that draws the images. Not a test.
export default defineConfig({
  testDir: '.',
  testMatch: 'share-images.ts',
  outputDir: '../test-results/share',
  use: { viewport: { width: 1200, height: 630 } },
});
