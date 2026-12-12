/**
 * End-to-end tests: real browser, real Next.js production build, real FastAPI backend on an isolated SQLite
 * database. See docs/E2E_TESTING.md for setup, commands, fixture conventions and CI requirements.
 */
import fs from "node:fs";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { BACKEND_DIR, BACKEND_PORT, BACKEND_URL, BASE_URL, FRONTEND_DIR, FRONTEND_PORT, PYTHON, STATE_DIR, backendEnv } from "./e2e/support/env";

const CI = !!process.env.CI;
fs.mkdirSync(STATE_DIR, { recursive: true });

const py = JSON.stringify(PYTHON);
const initLog = JSON.stringify(path.join(STATE_DIR, "init.log"));

export default defineConfig({
  testDir: "./e2e/tests",
  outputDir: "./test-results",
  // One backend database is shared by the whole run and reset before every test, so tests run one at a time.
  fullyParallel: false,
  workers: 1,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: CI ? [["list"], ["html", { open: "never" }], ["github"]] : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: BASE_URL,
    locale: "en-GB",
    timezoneId: "Europe/Lisbon",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      // Every journey on a laptop-sized screen, except the checks that only make sense on a phone.
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
      grepInvert: /@mobile-only/,
    },
    {
      // Journeys tagged @mobile or @mobile-only, on a phone-sized touch screen.
      name: "mobile",
      use: { ...devices["Pixel 7"] },
      grep: /@mobile/,
    },
  ],
  webServer: [
    {
      // Fresh database from the participant datasets, a 'baseline' snapshot for the per-test reset, then the API.
      name: "backend",
      command: `${py} -m app.cli init > ${initLog} 2>&1 && ${py} -m app.cli serve --host 127.0.0.1 --port ${BACKEND_PORT}`,
      cwd: BACKEND_DIR,
      env: backendEnv() as Record<string, string>,
      url: `${BACKEND_URL}/api/auth/config`,
      timeout: 240_000,
      reuseExistingServer: !CI && !process.env.E2E_FRESH,
      stdout: "ignore",
      stderr: "pipe",
    },
    {
      // Production build: the same code path users get. BACKEND_URL is baked into the /api rewrite at build time.
      name: "frontend",
      command: `${process.env.E2E_SKIP_BUILD ? "" : "npm run build && "}npx next start -H 127.0.0.1 -p ${FRONTEND_PORT}`,
      cwd: FRONTEND_DIR,
      env: { ...(process.env as Record<string, string>), BACKEND_URL, NEXT_TELEMETRY_DISABLED: "1" },
      url: `${BASE_URL}/login`,
      timeout: 360_000,
      reuseExistingServer: !CI && !process.env.E2E_FRESH,
      stdout: "ignore",
      stderr: "pipe",
    },
  ],
});
