import { expect, signIn, test } from "./fake-api";

const LIST = "/api/github/discovery/issues";
const issue = (number: number, title: string, more: object = {}) => ({
  id: number, number, title, body: "Steps to reproduce are in the description.", html_url: `https://github.com/sample/repo/issues/${number}`, state: "open",
  comments: 2, user: { login: "sam", avatar_url: "" }, labels: [{ name: "good first issue" }], assignees: [], repository_owner: "sample", repository_name: "repo",
  repository_full_name: "sample/repo", language: "TypeScript", created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-20T10:00:00Z", matchScore: 80,
  recommendationCategory: "GOOD_FIRST_ISSUE", estimatedDifficulty: "BEGINNER", whyItMatches: "It is about TypeScript.", technologiesInvolved: ["TypeScript"],
  learningValue: "Learn how the parser works.", requirements: [], blockers: [], isUnassigned: true, repositoryRelationship: "EXTERNAL", ...more,
});
const ISSUES = [issue(1, "Fix the parser"), issue(2, "Speed up the crawler", { language: "Go", estimatedDifficulty: "ADVANCED" })];

test("without an account the page offers GitHub and asks for nothing", async ({ page, api }) => {
  await page.goto("/issues");
  await expect(page.getByRole("heading", { name: "Connect GitHub to discover issues" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("button", { name: "Continue with GitHub" })).toBeEnabled();
  expect(api.requests(`GET ${LIST}`)).toEqual([]);
});

test.describe("with an account", () => {
  test.beforeEach(async ({ page, api }) => {
    await signIn(page, api);
    // The server filters and knows what is saved, so this does too.
    const saved = new Set<string>();
    api.on(`GET ${LIST}`, ({ search }) => {
      const items = ISSUES.map((item) => ({ ...item, isSaved: saved.has(`sample/repo#${item.number}`) }))
        .filter((item) => search.get("tab") !== "saved" || item.isSaved)
        .filter((item) => !search.get("query") || item.title.toLowerCase().includes(search.get("query")!.toLowerCase()))
        .filter((item) => !search.get("language") || item.language === search.get("language"))
        .filter((item) => !search.get("difficulty") || item.estimatedDifficulty === search.get("difficulty"));
      return { json: { items, total: items.length, page: 1, limit: 20, tab: search.get("tab"), rateLimitRemaining: 25 } };
    });
    api.on("POST /api/github/discovery/saved", ({ body }) => {
      saved.add(String(body.issue_key));
      return { status: 201, json: { saved: {} } };
    });
    for (const { number } of ISSUES) {
      api.on(`DELETE /api/github/discovery/saved/sample/repo#${number}`, () => {
        saved.delete(`sample/repo#${number}`);
        return { json: {} };
      });
    }
    await page.goto("/issues");
    await expect(page.getByRole("button", { name: "Fix the parser" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Speed up the crawler" })).toBeVisible();
  });

  test("the search and the filters go to the API and narrow the list", async ({ page, api }) => {
    const parser = page.getByRole("button", { name: "Fix the parser" });
    const crawler = page.getByRole("button", { name: "Speed up the crawler" });
    const search = page.getByPlaceholder("Search issues across GitHub by keyword, topic, label...");
    await search.fill("parser");
    await search.press("Enter");
    await expect(crawler).toHaveCount(0);
    await expect(parser).toBeVisible();

    await search.fill("");
    await search.press("Enter");
    await expect(crawler).toBeVisible();
    await page.getByRole("combobox").filter({ hasText: "All Languages" }).selectOption("Go");
    await expect(parser).toHaveCount(0);
    await page.getByRole("combobox").filter({ hasText: "All Difficulties" }).selectOption("BEGINNER");
    await expect(page.getByRole("heading", { name: "No issues match these discovery criteria" })).toBeVisible();
    const last = api.requests(`GET ${LIST}`).at(-1)!.search;
    expect([last.get("language"), last.get("difficulty"), last.get("query")]).toEqual(["Go", "BEGINNER", null]);
  });

  test("an issue can be saved, found under Saved, and removed again", async ({ page, api }) => {
    const card = page.locator("article, div").filter({ has: page.getByRole("button", { name: "Fix the parser" }) }).filter({ has: page.getByTitle(/save/i) }).last();
    await card.getByTitle("Save issue").click();
    await expect(card.getByTitle("Remove from saved")).toBeVisible();
    expect(api.requests("POST /api/github/discovery/saved")[0].body).toMatchObject({ issue_key: "sample/repo#1", title: "Fix the parser", is_assigned: false });

    await page.getByRole("button", { name: /^Saved/ }).first().click();
    await expect(page.getByRole("button", { name: "Speed up the crawler" })).toHaveCount(0);
    await page.getByTitle("Remove from saved").click();
    await expect(page.getByRole("heading", { name: "No saved issues yet" })).toBeVisible();
    expect(api.requests("DELETE /api/github/discovery/saved/sample/repo#1")).toHaveLength(1);
  });

  test("the details of an issue open next to the list", async ({ page, api }) => {
    api.on(`GET ${LIST}/sample/repo/1`, {
      json: {
        issue: {
          ...ISSUES[0], commentsList: [{ id: 1, author: { login: "kim", avatar_url: "" }, body: "I can still see this.", created_at: "2026-12-10T10:00:00Z" }],
          repository: { owner: "sample", name: "repo", fullName: "sample/repo", htmlUrl: "https://github.com/sample/repo", description: null, language: "TypeScript", collabSpaceRepositoryId: null, isCollabSpaceConnected: false, userIsMember: false },
          author: { login: "sam", avatar_url: "" }, isSaved: false,
          contributionPrep: { summary: "A bug in one file.", suggestedFirstSteps: ["Run the parser tests"], technicalRequirements: [], questionsToClarify: [], potentialAreas: [] },
        },
      },
    });
    await page.getByRole("button", { name: "Fix the parser" }).click();
    await expect(page.getByText("Run the parser tests")).toBeVisible();
    await expect(page.getByText("I can still see this.")).toBeVisible();
    await page.getByRole("button", { name: "Close detail view" }).click();
    await expect(page.getByText("Run the parser tests")).toHaveCount(0);
  });
});

test("when GitHub's limit is reached the page says so and can try again", async ({ page, api }) => {
  await signIn(page, api);
  let limited = true;
  api.on(`GET ${LIST}`, () => (limited ? { status: 503, json: { message: "GitHub API rate limit reached." } } : { json: { items: ISSUES, total: 2, page: 1, limit: 20, tab: "for-you", rateLimitRemaining: 30 } }));
  await page.goto("/issues");
  await expect(page.getByRole("heading", { name: "Could not load GitHub issues" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("GitHub API rate limit reached.")).toBeVisible();
  limited = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("button", { name: "Fix the parser" })).toBeVisible();
});
