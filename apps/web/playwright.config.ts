import { defineConfig, devices } from "@playwright/test";

const url = process.env.E2E_URL ?? "http://localhost:3200";

/**
 * Runs against the whole app, starting it when nothing answers yet. Vendor clients are replaced by doubles, so a run costs nothing.
 * The specs make and remove their own people, which needs the local database values: bash -c 'source scripts/env.sh && cd apps/web && npx playwright test'
 */
export default defineConfig({
  testDir: "e2e",
  // One browser at a time: the machine also runs the database, the jobs server and the app
  workers: 1,
  fullyParallel: false,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  outputDir: "test-results",
  use: { baseURL: url, locale: "en-GB", timezoneId: "Europe/London", trace: "retain-on-failure", screenshot: "only-on-failure",
    // Set this to use a Chromium already on the machine instead of the build from: npx playwright install chromium
    ...(process.env.E2E_BROWSER ? { launchOptions: { executablePath: process.env.E2E_BROWSER } } : {}) },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] }, grep: /@phone/ },
  ],
  ...(process.env.E2E_URL ? {} : { webServer: { command: "bash ../../scripts/dev.sh", url: `${url}/signin`, reuseExistingServer: true, timeout: 240_000, gracefulShutdown: { signal: "SIGTERM" as const, timeout: 10_000 }, env: { INTEGRATION_DOUBLES: process.env.INTEGRATION_DOUBLES ?? "1" } } }),
});
