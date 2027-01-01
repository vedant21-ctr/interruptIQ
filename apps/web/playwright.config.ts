import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:80',
    headless: true,
    screenshot: 'only-on-failure',
  },
  reporter: [['list']],
});
