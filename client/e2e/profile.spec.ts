import { expect, signIn, test } from "./fake-api";

const PROFILE = "/api/github/discovery/profile";
const PROGRESS = "/api/github/discovery/progress";
const profile = {
  id: "profile", userId: "user", technologies: ["TypeScript"], topics: ["parsers"], experienceLevel: "BEGINNER", learningGoals: [], preferredIssueTypes: ["bug"],
  experienceSummary: "Works on small web apps.", inferredFromGithub: true, lastSyncedAt: null, githubUsername: "alex", connectedRepositoriesCount: 3,
};
const progress = { githubLogin: "alex", assignedCount: 0, limit: 2, nextStep: "REQUEST_ISSUE", items: [] };

test("without an account the page offers GitHub and asks for nothing", async ({ page, api }) => {
  await page.goto("/profile");
  await expect(page.getByRole("heading", { name: "Connect GitHub for your profile" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("button", { name: "Continue with GitHub" })).toBeEnabled();
  expect([...api.requests(`GET ${PROFILE}`), ...api.requests(`GET ${PROGRESS}`)]).toEqual([]);
});

test.describe("with an account", () => {
  test.beforeEach(async ({ page, api }) => {
    await signIn(page, api);
    api.on(`GET ${PROFILE}`, { json: { profile } });
    api.on(`GET ${PROGRESS}`, { json: progress });
  });

  test("changes are saved and still there after a reload", async ({ page, api }) => {
    let stored = profile;
    api.on(`GET ${PROFILE}`, () => ({ json: { profile: stored } }));
    api.on(`PUT ${PROFILE}`, ({ body }) => {
      stored = { ...stored, technologies: body.technologies as string[] };
      return { json: { profile: stored } };
    });
    await page.goto("/profile");
    await expect(page.getByLabel("Contributor profile summary")).toContainText("@alex");
    await page.getByRole("button", { name: "TypeScript" }).click();
    await page.getByRole("button", { name: "Rust" }).click();
    await page.getByPlaceholder("Add another technology…").fill("Zig");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByText("Profile saved")).toBeVisible();
    expect(api.requests(`PUT ${PROFILE}`).map(({ body }) => body)).toEqual([
      { technologies: ["Rust", "Zig"], topics: ["parsers"], experience_level: "BEGINNER", learning_goals: [], preferred_issue_types: ["bug"] },
    ]);
    await page.reload();
    await expect(page.getByRole("button", { name: "Zig" })).toBeVisible();
  });

  test("a change that was not saved says so", async ({ page, api }) => {
    api.on(`PUT ${PROFILE}`, { status: 500 });
    await page.goto("/profile");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByRole("alert")).toHaveText("Could not save. Please try again.");
    await expect(page.getByText("Profile saved")).toHaveCount(0);
  });

  test("a profile that can't be loaded can be loaded again", async ({ page, api }) => {
    let broken = true;
    api.on(`GET ${PROFILE}`, () => (broken ? { status: 503, json: { message: "GitHub is not available." } } : { json: { profile } }));
    await page.goto("/profile");
    await expect(page.getByRole("alert")).toContainText("GitHub is not available.", { timeout: 20_000 });
    broken = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByLabel("Contributor profile summary")).toContainText("@alex");
  });

  test("the progress shows the assigned issues and the next step, also after an error", async ({ page, api }) => {
    const issue = {
      id: "issue", number: 7, title: "Fix the parser", htmlUrl: "https://github.com/sample/repo/issues/7", repository: "sample/repo",
      stage: "ASSIGNED", countsTowardLimit: true, pullRequest: null,
    };
    let broken = true;
    api.on(`GET ${PROGRESS}`, () =>
      broken ? { status: 503, json: { message: "GitHub is not available." } } : { json: { ...progress, assignedCount: 1, nextStep: "OPEN_PR", items: [issue] } });
    await page.goto("/profile");
    const panel = page.getByRole("region", { name: "Contribution progress" });
    await expect(panel.getByRole("alert")).toContainText("GitHub is not available.", { timeout: 20_000 });
    await expect(page.getByLabel("Contributor profile summary")).toContainText("@alex");
    broken = false;
    await panel.getByRole("button", { name: "Try again" }).click();
    await expect(panel).toContainText("1 of 2 assigned issues");
    await expect(panel).toContainText("Work on your issue and open a pull request");
    await expect(panel.getByRole("link", { name: "Fix the parser" })).toHaveAttribute("href", issue.htmlUrl);
  });
});
