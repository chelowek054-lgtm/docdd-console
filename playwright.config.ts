import { defineConfig } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const baseURL = 'http://127.0.0.1:3189';
process.env.DOCDD_MAPS_E2E_ROOT ??= mkdtempSync(join(tmpdir(), 'docdd-maps-browser-'));

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/cleanup.ts',
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 30_000 },
  outputDir: '.data/playwright-results',
  use: {
    baseURL,
    channel: process.env.PLAYWRIGHT_CHROME === '1' ? 'chrome' : undefined,
    trace: 'retain-on-failure',
    viewport: { width: 1440, height: 1100 }
  },
  webServer: {
    command: 'tsx e2e/seed.ts && nuxt dev --host 127.0.0.1 --port 3189',
    url: baseURL + '/api/auth/me',
    env: { DOCDD_AUTH: 'on', DOCDD_MODE: 'local', DOCDD_DATA_DIR: join(process.env.DOCDD_MAPS_E2E_ROOT, 'data') },
    timeout: 180_000
  }
});
