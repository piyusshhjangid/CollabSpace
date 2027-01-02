import { expect, test, type Page } from "@playwright/test";

const ARCHITECTURE = "/api/github/public/sample/repo/architecture";
const PULLS = "/api/github/public/sample/repo/pull-requests";
const files = ["src/index.ts", "src/routes.ts"];
const snapshot = {
  id: "snapshot", owner_login: "sample", repository_name: "repo", commit_sha: "abcdef0123456789", analysis_mode: "STATIC", created_at: "2026-12-20T10:00:00Z",
  graph: {
    schemaVersion: 7, overview: "A small web server.", nodes: [], edges: [], externalDependencies: [], warnings: [],
    stats: { filesAnalyzed: 2, filesSkipped: 0, importCount: 1, truncated: false },
    diagram: {
      groups: [{ id: "app", label: "Application" }], truncated: false,
      nodes: files.map((path) => ({ id: path, title: path, path, groupId: "app", entryPoint: path === files[0] })),
      edges: [{ id: "e1", source: files[0], target: files[1], label: "imports", kind: "direct" }],
    },
  },
};

const checks = (state: string, ...names: string[]) => ({ state, checks: names.map((name) => ({ name, state, url: `https://ci.example/${name}` })) });
const unavailable = (reason: string) => ({ state: "unavailable", reason, checks: [] });
const pull = (number: number, title: string, more: object = {}) => ({
  number, title, htmlUrl: `https://github.com/sample/repo/pull/${number}`, author: { login: "alex", avatarUrl: null }, isDraft: false,
  baseBranch: "develop", updatedAt: "2026-12-20T10:00:00Z", review: "APPROVED", checks: checks("passing", "build"), ...more,
});
const list = (pullRequests: object[], more: object = {}) => ({ json: { targetBranch: "develop", nextPage: null, pullRequests, ...more } });

type Answer = { status?: number; json: object };
let map: object | null;
let answer: (page: string | null) => Answer | Promise<Answer>;
let asked: string[];

test.beforeEach(async ({ page, baseURL }) => {
  map = snapshot;
  answer = () => list([pull(1, "Green and approved")]);
  asked = [];
  const { origin } = new URL(baseURL!);
  // No test talks to GitHub or to a server.
  await page.route((url) => url.origin !== origin, (route) => route.abort());
  await page.route((url) => url.origin === origin && /^\/(api|auth)\//.test(url.pathname), async (route) => {
    const { pathname, search, searchParams } = new URL(route.request().url());
    asked.push(pathname + search);
    if (pathname === ARCHITECTURE) return route.fulfill({ json: { repository: { fullName: "sample/repo", defaultBranch: "main" }, snapshot: map, job: null } });
    return route.fulfill(pathname === PULLS ? await answer(searchParams.get("page")) : { status: 501, json: {} });
  });
});

const button = (page: Page) => page.getByRole("button", { name: "Pull requests" });
const section = (page: Page) => page.getByRole("region", { name: "Open pull requests" });
const row = (page: Page, title: string) => section(page).getByRole("listitem").filter({ hasText: title });
const pullRequests = () => asked.filter((path) => path.startsWith(PULLS));

test("the list loads when it is opened, and not before", async ({ page }) => {
  let show = () => {};
  answer = () => new Promise((resolve) => { show = () => resolve(list([pull(1, "Green and approved")])); });
  await page.goto("/sample/repo");
  await expect(page.getByRole("heading", { name: "How sample/repo works" })).toBeVisible();
  await expect(button(page)).toHaveAttribute("aria-expanded", "false");
  expect(asked).toEqual([ARCHITECTURE]);

  await button(page).click();
  await expect(button(page)).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(`#${await button(page).getAttribute("aria-controls")}`)).toHaveRole("region");
  await expect(section(page).getByRole("status")).toHaveText("Loading pull requests…");
  show();
  await expect(row(page, "Green and approved")).toContainText("Ready to merge");
  await expect(section(page).getByRole("status")).toHaveCount(0);

  // What was loaded a moment ago is still there.
  await button(page).click();
  await expect(section(page)).toHaveCount(0);
  await button(page).click();
  await expect(row(page, "Green and approved")).toBeVisible();
  expect(asked).toEqual([ARCHITECTURE, `${PULLS}?page=1`]);
});

test("every pull request shows its checks, its review and where it goes", async ({ page }) => {
  const failing = { state: "failing", checks: [...checks("failing", "test").checks, { name: "deploy", state: "failing", url: null }, ...checks("passing", "lint").checks] };
  answer = () => list([
    pull(1, "Green and approved"),
    pull(2, "Red and into main", { baseBranch: "main", review: "CHANGES_REQUESTED", checks: failing }),
    pull(3, "Still running", { isDraft: true, review: "NONE", checks: checks("pending", "build"), author: null }),
    pull(4, "Without checks", { review: "COMMENTED", checks: unavailable("NO_CHECKS") }),
    pull(5, "Hidden", { review: "UNKNOWN", checks: unavailable("NO_PERMISSION") }),
    pull(6, "Lost", { review: "UNKNOWN", checks: unavailable("ERROR") }),
  ]);
  await page.goto("/sample/repo#pull-requests");

  const green = row(page, "Green and approved");
  for (const text of ["#1 by alex · updated Dec 20", "Checks passing", "Approved", "Into develop", "Ready to merge"]) await expect(green).toContainText(text);
  await expect(green.getByRole("link", { name: "Green and approved" })).toHaveAttribute("href", "https://github.com/sample/repo/pull/1");
  await expect(green.getByText("build")).toBeHidden();

  const red = row(page, "Red and into main");
  for (const text of ["2 of 3 checks failing", "Changes requested", "Into main, not develop"]) await expect(red).toContainText(text);
  // The failed checks are in sight, with a link if GitHub has one.
  await expect(red.getByRole("link", { name: "Details of test" })).toHaveAttribute("href", "https://ci.example/test");
  await expect(red.getByText("deploy")).toBeVisible();
  await expect(red.getByRole("link", { name: "Details of deploy" })).toHaveCount(0);

  await expect(row(page, "Still running")).toContainText("#3 · updated");
  await expect(row(page, "Still running")).toContainText("Not ready: still a draft, checks are running, needs an approval");
  await expect(row(page, "Without checks")).toContainText("GitHub has no checks for this pull request.");
  await expect(row(page, "Without checks")).toContainText("Reviewed, not approved");
  await expect(row(page, "Hidden")).toContainText("Not ready: checks are unknown, reviews are unknown");
  await expect(row(page, "Hidden")).toContainText("GitCollab can’t read the checks and reviews");
  await expect(row(page, "Lost")).toContainText("GitHub didn’t answer.");
});

test("a branch gets no mark when nobody knows where pull requests should go", async ({ page }) => {
  answer = () => list([pull(1, "Into main", { baseBranch: "main" })], { targetBranch: null });
  await page.goto("/sample/repo#pull-requests");
  await expect(row(page, "Into main")).toContainText("Ready to merge");
  await expect(row(page, "Into main")).not.toContainText("not");
});

test("the address says whether the list is open", async ({ page }) => {
  await page.goto("/sample/repo/tree/feat%2Fmap?from=mail#pull-requests");
  await expect(row(page, "Green and approved")).toBeVisible();
  const entries = await page.evaluate(() => history.length);
  await button(page).click();
  await expect(page).toHaveURL(/\/sample\/repo\/tree\/feat%2Fmap\?from=mail$/);
  await expect(section(page)).toHaveCount(0);
  await button(page).click();
  await expect(page).toHaveURL(/\/sample\/repo\/tree\/feat%2Fmap\?from=mail#pull-requests$/);
  expect(await page.evaluate(() => history.length)).toBe(entries);

  // Another anchor on the page changes nothing, going back does.
  await page.getByRole("link", { name: "Info", exact: true }).click();
  await expect(page).toHaveURL(/#repository-overview$/);
  await expect(section(page)).toBeVisible();
  await button(page).click();
  await expect(section(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\?from=mail$/);
  await page.goBack();
  await expect(section(page)).toBeVisible();
});

test("the link at the end of the page opens the list at the top", async ({ page }) => {
  await page.goto("/sample/repo");
  const link = page.getByRole("navigation", { name: "Repository sections" }).getByRole("link", { name: "Pull requests" });
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(row(page, "Green and approved")).toBeInViewport();
  await expect(page).toHaveURL(/\/sample\/repo#pull-requests$/);
  await expect(button(page)).toBeFocused();
});

test("it works with the keyboard and without a map", async ({ page }) => {
  map = null;
  await page.goto("/sample/repo");
  await expect(page.getByRole("heading", { name: "Map this repository" })).toBeVisible();
  await page.getByRole("link", { name: "Info", exact: true }).focus();
  // "Context" needs a map and is skipped.
  await page.keyboard.press("Tab");
  await expect(button(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(row(page, "Green and approved")).toBeVisible();
  await row(page, "Green and approved").getByText("1 check", { exact: true }).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Details of build" })).toBeFocused();
});

test("a repository without open pull requests says so", async ({ page }) => {
  answer = () => list([], { targetBranch: null });
  await page.goto("/sample/repo#pull-requests");
  await expect(section(page)).toContainText("No open pull requests.");
});

test("more pull requests can be loaded, also after an error", async ({ page }) => {
  let broken = true;
  answer = (number) => {
    if (number === "1") return list([pull(3, "Third"), pull(2, "Second")], { nextPage: 2 });
    // Somebody has changed the third one in between, so the second one has moved to this page.
    return broken ? { status: 503, json: { message: "GitHub could not be reached." } } : list([pull(2, "Second"), pull(1, "First")]);
  };
  await page.goto("/sample/repo#pull-requests");
  await section(page).getByRole("button", { name: "Show more" }).click();
  await expect(section(page).getByRole("alert")).toContainText("GitHub could not be reached.");
  await expect(row(page, "Third")).toBeVisible();

  broken = false;
  await section(page).getByRole("button", { name: "Try again" }).click();
  await expect(section(page).getByRole("heading", { level: 3 })).toHaveText(["Third", "Second", "First"]);
  await expect(section(page).getByRole("alert")).toHaveCount(0);
  await expect(section(page).getByRole("button", { name: "Show more" })).toHaveCount(0);
  expect(pullRequests()).toEqual([1, 2, 2].map((number) => `${PULLS}?page=${number}`));
});

test("a list that can't be loaded says why and can be loaded again", async ({ page }) => {
  let broken = true;
  answer = () => (broken ? { status: 503, json: { message: "GitHub’s request limit is used up for now." } } : list([pull(1, "Green and approved")]));
  await page.goto("/sample/repo#pull-requests");
  const alert = section(page).getByRole("alert");
  await expect(alert).toContainText("GitHub’s request limit is used up for now.");
  await expect(alert.getByRole("link", { name: "Pull requests on GitHub" })).toHaveAttribute("href", "https://github.com/sample/repo/pulls");
  expect(pullRequests()).toHaveLength(1);

  broken = false;
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(row(page, "Green and approved")).toBeVisible();
  await expect(alert).toHaveCount(0);
});

test("running checks are looked at again every minute, but not when the list is closed", async ({ page }) => {
  let state = "pending";
  answer = () => list([pull(1, "Still running", { checks: checks(state, "build") })]);
  await page.clock.install();
  await page.goto("/sample/repo#pull-requests");
  await expect(row(page, "Still running")).toContainText("1 of 1 check running");
  await page.clock.runFor(61_000);
  await expect.poll(() => pullRequests().length).toBe(2);

  await button(page).click();
  await page.clock.runFor(180_000);
  await expect(section(page)).toHaveCount(0);
  expect(pullRequests()).toHaveLength(2);

  state = "passing";
  await button(page).click();
  await expect(row(page, "Still running")).toContainText("Checks passing");
  await page.clock.runFor(180_000);
  await expect(row(page, "Still running")).toContainText("Ready to merge");
  expect(pullRequests()).toHaveLength(3);
});

test("nothing sticks out on a small phone", async ({ page }) => {
  const long = "a_name_without_a_single_space_".repeat(5);
  answer = () => list([pull(1, long, { baseBranch: long, author: { login: "a".repeat(39), avatarUrl: null }, checks: checks("failing", long) })], { nextPage: 2 });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/sample/repo#pull-requests");
  await expect(section(page).getByRole("heading", { name: long })).toBeVisible();
  const { left, right } = await section(page).evaluate((element) => {
    const boxes = [...element.querySelectorAll("*")].map((child) => child.getBoundingClientRect());
    return { left: Math.min(...boxes.map((box) => box.left)), right: Math.max(...boxes.map((box) => box.right)) };
  });
  expect(left).toBeGreaterThanOrEqual(0);
  expect(right).toBeLessThanOrEqual(320);
  expect(await page.getByRole("main").evaluate((main) => main.scrollWidth)).toBeLessThanOrEqual(320);
});
