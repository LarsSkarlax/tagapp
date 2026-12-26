// Tests im echten Browser: npm run test:browser
//
// Chromium steht für Chrome, Edge und Android, WebKit ist die Technik hinter
// Safari auf iPad, iPhone und Mac. Einmal vorher: npx playwright install chromium webkit
// CHROMIUM_PATH: einen schon vorhandenen Chromium benutzen, statt ihn zu laden.
import { defineConfig, devices } from '@playwright/test';

const executablePath = process.env.CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  expect: { timeout: 8_000 },
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { locale: 'de-DE', timezoneId: 'Europe/Berlin', trace: 'on-first-retry', screenshot: 'only-on-failure' },
  projects: [
    { name: 'chrome', use: { ...devices['Desktop Chrome'], launchOptions: { executablePath } } },
    { name: 'ipad-safari', use: { ...devices['iPad Pro 11 landscape'] } },
  ],
});
