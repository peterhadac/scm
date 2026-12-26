import { defineConfig } from '@playwright/test';

// Unit tests for the logic in src/lib (issue #233). Playwright's runner reads
// TypeScript and the @/ alias as it is; these tests open no browser and need no build.
export default defineConfig({
  testDir: './unit',
  // Its own folder: each run empties it, and the e2e suite may be running too.
  outputDir: './test-results/unit',
  forbidOnly: Boolean(process.env.CI),
});
