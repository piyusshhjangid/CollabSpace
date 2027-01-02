import { expect, test } from "@playwright/test";
import type { RepoAtlasResponse } from "../src/api/repoAtlas";

const fixture: RepoAtlasResponse = {
  repository: { fullName: "demo/project", defaultBranch: "main", visibility: "public" },
  job: null,
  snapshot: {
    id: "snapshot", owner_login: "demo", repository_name: "project",
    commit_sha: "abcdef123456", analysis_mode: "STATIC", created_at: "2027-01-01",
    graph: {
      schemaVersion: 7, overview: "Synthetic architecture for mobile layout testing.",
      nodes: [], edges: [], externalDependencies: [], warnings: [],
      stats: { filesAnalyzed: 2, filesSkipped: 0, importCount: 1, truncated: false },
      diagram: {
        groups: [{ id: "app", label: "App" }],
        nodes: [
          { id: "src/main.ts", title: "Main", path: "src/main.ts", groupId: "app", entryPoint: true },
          { id: "src/helper.ts", title: "Helper", path: "src/helper.ts", groupId: "app", entryPoint: false },
        ],
        edges: [{ id: "edge", source: "src/main.ts", target: "src/helper.ts", label: "imports" }],
        truncated: false,
      },
    },
  },
};

test.beforeEach(async ({ page, baseURL }) => {
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === new URL(baseURL!).origin ? route.continue() : route.abort());
  await page.route((url) => url.pathname.startsWith("/api/"), (route) =>
    route.fulfill({ status: 404, json: { message: "Unexpected test request" } }));
  await page.route((url) => url.pathname.startsWith("/auth/"), (route) =>
    route.fulfill({ status: 401, json: { message: "Not signed in" } }));
  await page.route("**/api/github/public/demo/project/architecture", (route) =>
    route.fulfill({ json: fixture }));
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test("all four intelligence tabs and header actions fit a 375px viewport", async ({ page }) => {
  await page.goto("/demo/project");
  const tabs = page.getByRole("tab");
  await expect(tabs).toHaveCount(4);
  for (const tab of await tabs.all()) {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    expect(await tab.evaluate((element) => element.getBoundingClientRect().right)).toBeLessThanOrEqual(375);
  }
  const action = page.getByRole("button", { name: "Export", exact: true });
  await action.click();
  const menu = page.getByRole("menu", { name: "Export diagram" });
  await expect(menu).toBeVisible();
  expect(await menu.evaluate((element) => element.getBoundingClientRect().right)).toBeLessThanOrEqual(375);
  expect(await action.evaluate((element) => parseFloat(getComputedStyle(element).transitionDuration))).toBeLessThanOrEqual(0.0001);
});

test("Mermaid copy announces success, clears, and reports clipboard denial", async ({ page }) => {
  await page.addInitScript(() => {
    let attempts = 0;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => {
        if (attempts++ > 0) throw new Error("Clipboard denied");
        document.body.dataset.copied = text;
      } },
    });
  });
  await page.goto("/demo/project");
  const exportButton = page.getByRole("button", { name: "Export", exact: true });
  await exportButton.click();
  await page.getByRole("menuitem", { name: "Copy Mermaid" }).click();
  const toast = page.locator(".ri-copy-toast");
  await expect(toast).toHaveAttribute("role", "status");
  await expect(toast).toHaveText("Mermaid diagram copied.");
  expect(await page.locator("body").getAttribute("data-copied")).toContain("Main");
  expect(await toast.evaluate((element) => getComputedStyle(element).position)).toBe("fixed");
  await expect(toast).toHaveCount(0, { timeout: 5000 });
  await exportButton.click();
  await page.getByRole("menuitem", { name: "Copy Mermaid" }).click();
  await expect(toast).toHaveText("Clipboard denied");
  await expect(toast).toHaveClass(/ri-copy-toast-error/);
});
