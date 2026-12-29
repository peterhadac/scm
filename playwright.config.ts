import { defineConfig } from '@playwright/test';

// E2E_PORT: the port of a server you started yourself. Without it a taken 4321 is an error,
// because that server can be another checkout's build.
const port = process.env.E2E_PORT ?? '4321';

// Smoke tests for the built site (issue #43). `pnpm build` must have run
// first — preview serves dist/ as-is, which is exactly what Pages deploys.
export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  fullyParallel: true,
  // Keep baselines shared between macOS developers and the Linux CI runner.
  snapshotPathTemplate: '{testDir}/{testFileDir}/{testFileName}-snapshots/{arg}{-projectName}{ext}',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
  },
  // Without a graphics card (CI) each 3D frame costs a processor core about
  // 0.2 s, enough to make a test running beside it time out. So the recipes
  // come last, alone. Only them: `--project=recipes --no-deps`.
  projects: [
    { name: 'site', testIgnore: 'recipes.spec.ts' },
    { name: 'recipes', testMatch: 'recipes.spec.ts', dependencies: ['site'] },
  ],
  webServer: {
    command: `npm run preview -- --host 127.0.0.1 --port ${port}`,
    url: `http://127.0.0.1:${port}/`,
    reuseExistingServer: !!process.env.E2E_PORT,
    timeout: 30_000,
  },
});
