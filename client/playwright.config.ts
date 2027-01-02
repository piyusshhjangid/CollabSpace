import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:5173";

export default defineConfig({
  testDir: "./e2e",
  // Their pages have no route any more, see docs/DEPRECATED_FEATURES.md.
  testIgnore: ["contributor-journey.spec.ts", "github-feeds.spec.ts", "merge-dialog.spec.ts"],
  timeout: 60_000,
  fullyParallel: false,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Only the client. The API is answered by the tests, see e2e/fake-api.ts.
  ...(process.env.E2E_BASE_URL
    ? {}
    : { webServer: { command: "npm run dev -- --host 127.0.0.1 --port 5173 --strictPort", url: baseURL, reuseExistingServer: !process.env.CI } }),
});
