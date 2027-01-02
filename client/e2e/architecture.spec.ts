import { expect, test } from "./fake-api";

const PATH = "/api/github/public/sample/repo/architecture";
const COMMIT = "abcdef0123456789";
const repository = { owner: "sample", name: "repo", fullName: "sample/repo", defaultBranch: "main", visibility: "public" };
const job = (status: string, more: object = {}) => ({
  id: "job", status, stage: status, error_message: null, commit_sha: null, created_at: "2026-12-20T10:00:00Z", finished_at: null, ...more,
});
const snapshot = {
  id: "snapshot", owner_login: "sample", repository_name: "repo", commit_sha: COMMIT, analysis_mode: "STATIC", created_at: "2026-12-20T10:00:00Z",
  graph: {
    schemaVersion: 7,
    overview: "A small web server with one route.",
    diagram: {
      groups: [{ id: "app", label: "Application" }],
      nodes: [
        { id: "src/index.ts", title: "Server start", path: "src/index.ts", groupId: "app", entryPoint: true },
        { id: "src/routes.ts", title: "Route table", path: "src/routes.ts", groupId: "app", entryPoint: false },
      ],
      edges: [{ id: "e1", source: "src/index.ts", target: "src/routes.ts", label: "registers routes", kind: "direct" }],
      truncated: false,
    },
    nodes: [{ id: "src", label: "src", kind: "APP", description: "Two files.", filePaths: ["src/index.ts", "src/routes.ts"], language: "TypeScript", framework: null, entryPoint: true, circularDependency: false }],
    edges: [], externalDependencies: [], warnings: [], stats: { filesAnalyzed: 2, filesSkipped: 0, importCount: 1, truncated: false },
  },
};

test("a repository without a map gets one", async ({ page, api }) => {
  let state: { snapshot: object | null; job: object | null } = { snapshot: null, job: null };
  api.on(`GET ${PATH}`, () => ({ json: { repository, ...state } }));
  api.on(`POST ${PATH}/generate`, () => {
    state = { snapshot: null, job: job("QUEUED") };
    return { status: 202, json: { job: state.job, reused: false } };
  });
  api.on("POST /api/github/public/architecture/jobs/job/process", () => {
    state = { snapshot, job: job("COMPLETED", { stage: "READY", commit_sha: COMMIT }) };
    return { json: { job: state.job } };
  });

  await page.goto("/sample/repo");
  await expect(page.getByRole("heading", { name: "Map this repository" })).toBeVisible();
  await page.getByRole("button", { name: "Generate map" }).click();

  await expect(page.getByRole("heading", { name: "How sample/repo works" })).toBeVisible();
  await expect(page.getByText("A small web server with one route.")).toBeVisible();
  // In the diagram, and with a link to the file at the commit that was read.
  await expect(page.getByText("Route table").first()).toBeVisible();
  await expect(page.locator(`a[href="https://github.com/sample/repo/blob/${COMMIT}/src/index.ts"]`).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Map this repository" })).toHaveCount(0);
  expect(api.requests(`POST ${PATH}/generate`)).toHaveLength(1);
});

test("a map that failed says so and can be tried again", async ({ page, api }) => {
  let state: { snapshot: object | null; job: object } = { snapshot: null, job: job("FAILED", { error_message: "The repository is too large." }) };
  api.on(`GET ${PATH}`, () => ({ json: { repository, ...state } }));
  api.on(`POST ${PATH}/generate`, () => {
    state = { snapshot, job: job("COMPLETED", { stage: "READY" }) };
    return { status: 202, json: { job: state.job, reused: true } };
  });
  await page.goto("/sample/repo");
  await expect(page.getByRole("alert")).toContainText("The repository is too large.");
  await page.getByRole("alert").getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("heading", { name: "How sample/repo works" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a repository that can't be loaded can be loaded again", async ({ page, api }) => {
  let found = false;
  api.on(`GET ${PATH}`, () => (found ? { json: { repository, snapshot, job: null } } : { status: 404, json: { message: "Public repository not found." } }));
  await page.goto("/sample/repo");
  await expect(page.getByRole("alert")).toContainText("Public repository not found.", { timeout: 20_000 });
  found = true;
  await page.getByRole("button", { name: "Retry loading" }).click();
  await expect(page.getByRole("heading", { name: "How sample/repo works" })).toBeVisible();
});

test("a branch in the address is the branch that is read", async ({ page, api }) => {
  api.on(`GET ${PATH}`, { json: { repository: { ...repository, branch: "next" }, snapshot, job: null } });
  await page.goto("/sample/repo/tree/next");
  await expect(page.getByRole("heading", { name: "sample / repo (next)" })).toBeVisible();
  expect(api.requests(`GET ${PATH}`).map(({ search }) => search.get("branch"))).toEqual(["next"]);
});
