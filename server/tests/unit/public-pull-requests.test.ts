import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import app from "../../src/app.js";
import { checkState, getPublicPullRequests, toChecks, toReview } from "../../src/services/public-pull-requests.service.js";

const TOKEN = "token-of-the-server";
const REPO = "/repos/octo/app";
const PULLS = `${REPO}/pulls`;
const GRAPHQL = "/graphql";

const run = (name: string, conclusion: string | null, detailsUrl: string | null = `https://ci.example/${name}`) =>
  ({ __typename: "CheckRun" as const, name, status: conclusion ? "COMPLETED" : "IN_PROGRESS", conclusion, detailsUrl });
const status = (context: string, state: string, targetUrl: string | null = null) =>
  ({ __typename: "StatusContext" as const, context, state, targetUrl });
const rollup = (state: string, ...nodes: Array<ReturnType<typeof run> | ReturnType<typeof status>>) => ({ state, contexts: { nodes } });
const pull = (number: number, more: object = {}) => ({
  number, title: `Change ${number}`, html_url: `https://github.com/octo/app/pull/${number}`, draft: false, updated_at: "2026-12-20T10:00:00Z",
  user: { login: "alex", avatar_url: "https://avatars.example/alex" }, base: { ref: "develop" }, ...more,
});
const details = (checks: ReturnType<typeof rollup> | null, more: object = {}) => ({
  commits: { nodes: [{ commit: { statusCheckRollup: checks } }] },
  reviewDecision: null, latestOpinionatedReviews: { nodes: [] }, latestReviews: { nodes: [] }, ...more,
});
const passing = rollup("SUCCESS", run("test", "SUCCESS"));

// What GitHub answers, by path. A path without an answer behaves like a broken connection.
let github: Record<string, (body: any) => Response>;
const fetchMock = vi.fn(async (url: string, init: RequestInit) => github[new URL(url).pathname]!(init.body && JSON.parse(String(init.body))));
const asked = (path: string) => fetchMock.mock.calls.filter(([url]) => new URL(url).pathname === path);
const answerDetails = (repository: object, more: object = {}) => {
  github[GRAPHQL] = () => Response.json({ data: { repository: { develop: { name: "develop" }, ...repository } }, ...more });
};
const get = (path: string) => request(app).get(`/api/github/public/${path}`);

beforeEach(() => {
  vi.stubEnv("GITHUB_FALLBACK_TOKEN", TOKEN);
  vi.stubEnv("GITHUB_TOKEN", "");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  github = {
    [REPO]: () => Response.json({ private: false, default_branch: "main" }),
    [PULLS]: () => Response.json([pull(1), pull(2)]),
  };
  answerDetails({ p1: details(passing), p2: details(null) });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("checkState", () => {
  it.each([
    ["passing", ["SUCCESS", "NEUTRAL", "SKIPPED"]],
    ["failing", ["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"]],
    ["pending", ["PENDING", "EXPECTED", "STALE", "SOMETHING_NEW", null]],
  ] as const)("knows what is %s", (expected, results) => {
    for (const result of results) expect(checkState(result), String(result)).toBe(expected);
  });
});

describe("toChecks", () => {
  it("lists check runs and commit statuses together, the failing ones first", () => {
    const checks = toChecks(rollup("FAILURE", run("lint", "SUCCESS"), status("deploy", "PENDING"), run("build", null), run("test", "FAILURE"), status("coverage", "ERROR", "https://cov.example/1")));
    expect(checks).toEqual({
      state: "failing",
      checks: [
        { name: "coverage", state: "failing", url: "https://cov.example/1" },
        { name: "test", state: "failing", url: "https://ci.example/test" },
        { name: "build", state: "pending", url: "https://ci.example/build" },
        { name: "deploy", state: "pending", url: null },
        { name: "lint", state: "passing", url: "https://ci.example/lint" },
      ],
    });
  });

  it("takes the state from GitHub, which has seen more than the first hundred checks", () => {
    expect(toChecks(rollup("FAILURE", run("one", "SUCCESS"))).state).toBe("failing");
  });

  it("says that there are no checks", () => {
    expect(toChecks(null)).toEqual({ state: "unavailable", reason: "NO_CHECKS", checks: [] });
  });

  it.each(["javascript:alert(1)", "data:text/html,x", "/relative", "", null])("does not hand on %j as a link", (url) => {
    expect(toChecks(rollup("FAILURE", run("test", "FAILURE", url))).checks[0]!.url).toBeNull();
  });
});

describe("toReview", () => {
  it.each([
    // GitHub has decided.
    ["APPROVED", [], [], "APPROVED"],
    ["CHANGES_REQUESTED", ["APPROVED"], ["sam"], "CHANGES_REQUESTED"],
    // One approval, but the repository wants more.
    ["REVIEW_REQUIRED", ["APPROVED"], ["sam"], "COMMENTED"],
    ["REVIEW_REQUIRED", [], [], "NONE"],
    // Nothing to decide, because no review is required.
    [null, ["APPROVED"], ["sam"], "APPROVED"],
    [null, ["APPROVED", "CHANGES_REQUESTED"], ["sam", "kim"], "CHANGES_REQUESTED"],
    [null, ["DISMISSED", "APPROVED"], ["sam", "kim"], "APPROVED"],
    [null, ["DISMISSED"], ["sam"], "DISMISSED"],
    // No opinion, only comments. "alex" is the author, null a deleted account.
    [null, [], ["alex", "sam"], "COMMENTED"],
    [null, [], [null], "COMMENTED"],
    [null, [], ["alex"], "NONE"],
    [null, [], [], "NONE"],
  ])("%s with opinions %j and reviews by %j is %s", (reviewDecision, opinions, reviewers, expected) => {
    expect(toReview({
      reviewDecision,
      latestOpinionatedReviews: { nodes: opinions.map((state) => ({ state })) },
      latestReviews: { nodes: reviewers.map((login) => ({ author: login ? { login } : null })) },
    }, "alex")).toBe(expected);
  });
});

describe("GET /api/github/public/:owner/:name/pull-requests", () => {
  it("lists open pull requests with checks and review, and asks GitHub for the details once", async () => {
    github[PULLS] = () => Response.json([pull(7, { draft: true, base: { ref: "main" } }), pull(3, { user: null })]);
    answerDetails({
      p7: details(rollup("FAILURE", run("test", "FAILURE")), { latestOpinionatedReviews: { nodes: [{ state: "APPROVED" }] } }),
      p3: details(null),
    });

    const response = await get("octo/app/pull-requests");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      targetBranch: "develop",
      nextPage: null,
      pullRequests: [
        {
          number: 7, title: "Change 7", htmlUrl: "https://github.com/octo/app/pull/7", author: { login: "alex", avatarUrl: "https://avatars.example/alex" },
          isDraft: true, baseBranch: "main", updatedAt: "2026-12-20T10:00:00Z", review: "APPROVED",
          checks: { state: "failing", checks: [{ name: "test", state: "failing", url: "https://ci.example/test" }] },
        },
        {
          number: 3, title: "Change 3", htmlUrl: "https://github.com/octo/app/pull/3", author: null,
          isDraft: false, baseBranch: "develop", updatedAt: "2026-12-20T10:00:00Z", review: "NONE",
          checks: { state: "unavailable", reason: "NO_CHECKS", checks: [] },
        },
      ],
    });
    expect(response.headers["ratelimit-limit"]).toBe("30");
    expect(asked(GRAPHQL)).toHaveLength(1);
    const { query, variables } = JSON.parse(String(asked(GRAPHQL)[0]![1].body));
    expect(variables).toEqual({ owner: "octo", name: "app" });
    expect(query).not.toMatch(/octo|"app"/);
  });

  it("works without a token: the list is there, checks and reviews are not", async () => {
    vi.stubEnv("GITHUB_FALLBACK_TOKEN", "");
    const { status, body } = await get("octo/app/pull-requests");
    expect(status).toBe(200);
    expect(body.targetBranch).toBeNull();
    expect(body.pullRequests).toHaveLength(2);
    for (const { review, checks } of body.pullRequests) {
      expect([review, checks]).toEqual(["UNKNOWN", { state: "unavailable", reason: "NO_PERMISSION", checks: [] }]);
    }
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, init] of fetchMock.mock.calls) expect(init.headers).not.toHaveProperty("authorization");
  });

  it("answers for a private repository exactly as for a missing one", async () => {
    const answer = async () => {
      const { status, body } = await get("octo/app/pull-requests");
      return { status, message: body.message };
    };
    const refuse = (status: number) => () => Response.json({ message: "Not for you" }, { status });
    const hidden = () => Response.json({ private: true, default_branch: "main" });

    github = { [REPO]: refuse(404), [PULLS]: refuse(404) };
    const missing = await answer();
    expect(missing).toEqual({ status: 404, message: "Public repository not found on GitHub." });

    github = { [REPO]: hidden, [PULLS]: () => Response.json([pull(1, { title: "A secret plan" })]) };
    expect(await answer(), "readable with the token").toEqual(missing);
    github = { [REPO]: hidden, [PULLS]: refuse(403) };
    expect(await answer(), "without a readable list").toEqual(missing);
    github = { [REPO]: hidden };
    expect(await answer(), "with a list that never came").toEqual(missing);
    // GitHub's answer to a token that is not authorized for the single sign-on of an organization.
    github = { [REPO]: refuse(403), [PULLS]: refuse(403) };
    expect(await answer(), "behind single sign-on").toEqual(missing);
    expect(asked(GRAPHQL)).toEqual([]);
  });

  it.each([
    "octo/%2E%2E/pull-requests", "%2E%2E/app/pull-requests", "octo/a%2Fb/pull-requests", "oc%20to/app/pull-requests",
    ...["0", "51", "-1", "1.5", "two", "", "1&page=2"].map((page) => `octo/app/pull-requests?page=${page}`),
  ])("rejects %s without asking GitHub", async (path) => {
    expect((await get(path)).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("getPublicPullRequests", () => {
  const list = (page = 1) => getPublicPullRequests("octo", "app", page);
  const states = async () => (await list()).pullRequests.map(({ review, checks }) => [review, checks.state === "unavailable" ? checks.reason : checks.state]);

  it("knows whether there is another page", async () => {
    const link = { link: '<https://api.github.com/repositories/1/pulls?page=2>; rel="next", <https://api.github.com/repositories/1/pulls?page=9>; rel="last"' };
    github[PULLS] = () => Response.json([pull(1)], { headers: link });
    expect((await list(1)).nextPage).toBe(2);
    expect((await list(49)).nextPage).toBe(50);
    // The last one that can be asked for.
    expect((await list(50)).nextPage).toBeNull();
    expect(asked(PULLS).map(([url]) => new URL(url).search)).toEqual(
      [1, 49, 50].map((page) => `?state=open&sort=updated&direction=desc&per_page=20&page=${page}`),
    );
    github[PULLS] = () => Response.json([pull(1)], { headers: { link: link.link.replace('rel="next"', 'rel="first"') } });
    expect((await list(9)).nextPage).toBeNull();
  });

  it("expects pull requests to go into develop, or into the default branch if there is no develop", async () => {
    expect((await list()).targetBranch).toBe("develop");
    answerDetails({ develop: null, p1: details(null) });
    expect((await list()).targetBranch).toBe("main");
    answerDetails({ develop: null, p1: details(passing), p2: details(null) }, { errors: [{ type: "FORBIDDEN", path: ["repository", "develop"] }] });
    expect((await list()).targetBranch).toBeNull();
    expect(await states()).toEqual([["NONE", "passing"], ["NONE", "NO_CHECKS"]]);
  });

  it("does not count the approval of somebody without write access", async () => {
    github[PULLS] = () => Response.json([pull(1)]);
    // Like GitHub: only with writersOnly the approval of a stranger is left out.
    github[GRAPHQL] = ({ query }) => Response.json({
      data: { repository: { develop: null, p1: details(null, {
        latestOpinionatedReviews: { nodes: /latestOpinionatedReviews\([^)]*writersOnly: true\)/.test(query) ? [] : [{ state: "APPROVED" }] },
        latestReviews: { nodes: [{ author: { login: "stranger" } }] },
      }) } },
    });
    expect(await states()).toEqual([["COMMENTED", "NO_CHECKS"]]);
  });

  it("keeps the other pull requests when GitHub refuses one", async () => {
    answerDetails({ p1: details(passing), p2: details(null) }, { errors: [{ type: "FORBIDDEN", path: ["repository", "p2", "commits", "nodes", 0] }] });
    expect(await states()).toEqual([["NONE", "passing"], ["UNKNOWN", "NO_PERMISSION"]]);
  });

  it.each([
    ["the repository is hidden", () => Response.json({ data: { repository: null }, errors: [{ type: "NOT_FOUND", path: ["repository"] }] }), "NO_PERMISSION"],
    ["a scope is missing", () => Response.json({ errors: [{ type: "INSUFFICIENT_SCOPES", message: TOKEN }] }), "NO_PERMISSION"],
    ["the token may not use GraphQL", () => Response.json({ message: TOKEN }, { status: 403 }), "NO_PERMISSION"],
    ["the limit is used up", () => Response.json({ errors: [{ type: "RATE_LIMITED", message: TOKEN }] }), "ERROR"],
    ["the limit is used up, with 403", () => Response.json({ message: TOKEN }, { status: 403, headers: { "x-ratelimit-remaining": "0" } }), "ERROR"],
    ["GitHub has a problem", () => new Response("<html>", { status: 502 }), "ERROR"],
    ["the answer is cut off", () => new Response('{"data":'), "ERROR"],
    ["nobody answers", () => { throw new TypeError(`fetch failed: ${TOKEN}`); }, "ERROR"],
    ["the answer is empty", () => Response.json({ data: null }), "ERROR"],
  ])("keeps the list when there are no details, because %s", async (_why, answer, reason) => {
    github[GRAPHQL] = answer;
    const result = await list();
    expect(result.targetBranch).toBeNull();
    expect(result.pullRequests.map(({ number, title, baseBranch, review, checks }) => ({ number, title, baseBranch, review, checks }))).toEqual(
      [1, 2].map((number) => ({ number, title: `Change ${number}`, baseBranch: "develop", review: "UNKNOWN", checks: { state: "unavailable", reason, checks: [] } })),
    );
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });

  const answerWith = (status: number, headers = {}) => () => Response.json({ message: `GitHub says ${TOKEN}` }, { status, headers });
  it.each([
    ["a used up limit", answerWith(403, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1798761600" }), "GitHub’s request limit is used up for now. Try again later."],
    ["too much at once", answerWith(403, { "retry-after": "60" }), "GitHub’s request limit is used up for now. Try again later."],
    ["too many requests", answerWith(429), "GitHub’s request limit is used up for now. Try again later."],
    ["an expired token", answerWith(401), "GitHub could not list the pull requests (401)."],
    ["a problem at GitHub", answerWith(502), "GitHub could not list the pull requests (502)."],
    ["a broken connection", () => { throw new TypeError(`fetch failed: ${TOKEN}`); }, "GitHub could not be reached. Try again in a moment."],
  ])("answers %s with its own words", async (_what, answer, message) => {
    github[PULLS] = answer;
    await expect(list()).rejects.toMatchObject({ status: 503, message });
    github[REPO] = answer;
    await expect(list()).rejects.toMatchObject({ status: 503, message });
    expect(asked(GRAPHQL)).toEqual([]);
  });

  it("waits eight seconds for GitHub, not longer", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort(new DOMException(TOKEN, "TimeoutError")));
    // Never answers, and only gives up when it is told to.
    fetchMock.mockImplementationOnce((_url, { signal }) => new Promise((_resolve, reject) => { if (signal?.aborted) reject(signal.reason); }));
    await expect(list()).rejects.toMatchObject({ status: 503, message: "GitHub could not be reached. Try again in a moment." });
    expect(timeout.mock.calls).toEqual([[8_000], [8_000]]);
  });
});
