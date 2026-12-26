import { defineConfig } from '@playwright/test';

// E2E_PORT: test your own build when another server already holds 4321.
const port = process.env.E2E_PORT ?? '4321';

// Smoke tests for the built site (issue #43). `pnpm build` must have run
// first — preview serves dist/ as-is, which is exactly what Pages deploys,
// so the tests exercise the same artifact users get (base path /scm
// included).
export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: `http://localhost:${port}`,
  },
  webServer: {
    command: `npm run preview -- --port ${port}`,
    url: `http://localhost:${port}/scm/`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
