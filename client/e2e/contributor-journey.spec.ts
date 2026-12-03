import { expect, test } from "@playwright/test";

const email = process.env.E2E_MAINTAINER_EMAIL;
const password = process.env.E2E_MAINTAINER_PASSWORD;

test.describe("maintainer repository journey", () => {
  test.skip(!email || !password, "Set E2E_MAINTAINER_EMAIL and E2E_MAINTAINER_PASSWORD for a real test account.");

  test("signs in and reaches the repository-first workflow", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email Address").fill(email!);
    await page.getByLabel("Password").fill(password!);
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/$/);
    await page.getByRole("link", { name: "Repositories" }).click();
    await expect(page.getByRole("heading", { name: "Repositories" })).toBeVisible();
    await expect(page.getByText("I maintain a repository")).toBeVisible();
    await expect(page.getByText("I am a contributor")).toBeVisible();
  });
});
