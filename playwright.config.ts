import { defineConfig, devices } from '@playwright/test';

// Tests run the production build and the real Worker on a throwaway local D1 database (tests/fixtures.sql).
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:8788',
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
    // Safari's engine: most visitors on Mac and every visitor on iPhone.
    { name: 'safari', use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: 'node scripts/test-server.mjs',
    url: 'http://localhost:8788/api/catalog',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
