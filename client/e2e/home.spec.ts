import { expect, test } from "./fake-api";

const notMapped = { repository: { fullName: "facebook/react", defaultBranch: "main" }, snapshot: null, job: null };

for (const input of ["facebook/react", "https://github.com/facebook/react", "github.com/facebook/react.git"]) {
  test(`the search opens ${input}`, async ({ page, api }) => {
    api.on("GET /api/github/public/facebook/react/architecture", { json: notMapped });
    await page.goto("/");
    await page.getByLabel("GitHub repository URL or owner/repository").last().fill(input);
    await page.getByRole("button", { name: "Explore repository" }).click();
    await expect(page).toHaveURL("/facebook/react");
    await expect(page.getByRole("heading", { name: "facebook / react" })).toBeVisible();
  });
}

test("the search explains what it can't open, until something else is typed", async ({ page }) => {
  await page.goto("/");
  const search = page.getByLabel("GitHub repository URL or owner/repository").last();
  await search.fill("not a repository");
  await search.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("Enter a public GitHub repository, such as facebook/react.");
  await expect(page).toHaveURL("/");
  await search.fill("facebook/react");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("the navigation reaches every page without an account", async ({ page }) => {
  await page.goto("/");
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  for (const name of ["Architecture", "Context", "Issues", "Profile"]) {
    await navigation.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(`/${name.toLowerCase()}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
});

for (const [from, to] of [["/repositories", "/"], ["/repositories/1/architecture", "/"], ["/tasks", "/issues"], ["/tasks/1", "/issues"], ["/nothing/to/see/here", "/"]]) {
  test(`an old link to ${from} ends at ${to}`, async ({ page }) => {
    await page.goto(from);
    await expect(page).toHaveURL(to);
  });
}
