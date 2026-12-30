import { defineConfig } from '@playwright/test';

const baseURL = process.env.BASE_URL ?? 'http://127.0.0.1:18931/';
export default defineConfig({
  testDir: './test',
  testMatch: 'alpha.spec.ts',
  outputDir: 'build/playwright-results',
  timeout: 45_000,
  workers: 1,
  use: { baseURL, serviceWorkers: 'block', viewport: { width: 1280, height: 800 } },
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command:
          'python3 -m http.server 18931 --bind 127.0.0.1 --directory examples/demo_app/build',
        url: baseURL + 'qa-false/',
      },
});
