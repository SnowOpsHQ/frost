import { defineConfig } from '@playwright/test';

// Not a test suite: photographs the app for the website's homepage preview (specs/website.feature.md,
// app-captures). `pnpm test:e2e` never runs it (its file is no `*.e2e.ts`). Steps: website/README.md.
export default defineConfig({
  testDir: './e2e',
  testMatch: 'website-captures.ts',
  globalSetup: './e2e/global-setup.ts',
  outputDir: './test-results/website',
  fullyParallel: false,
  workers: 1,
  timeout: 240_000,
  expect: { timeout: 20_000 },
  forbidOnly: true,
  reporter: [['list']],
});
