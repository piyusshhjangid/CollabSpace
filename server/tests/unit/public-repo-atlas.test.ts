import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import app from "../../src/app.js";
import { matchIssueToSnapshot, normalizeBranchName } from "../../src/services/repo-atlas.service.js";
import * as repoAtlasRepo from "../../src/repositories/repo-atlas.repository.js";

// Null means Redis is not configured, which is what the tests use unless they set a client.
const redisFake = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("../../src/lib/redis.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/redis.js")>()),
  ensureRedisConnected: async () => redisFake.client,
}));
vi.mock("../../src/middleware/rateLimit.js", () => ({
  rateLimit: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

afterEach(() => { redisFake.client = null; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("matchIssueToSnapshot", () => {
  const sampleGraph = {
    overview: "API and UI modules",
    nodes: [
      {
        id: "mod-auth",
        label: "Auth Service",
        description: "Handles JWT and GitHub OAuth login",
        filePaths: ["server/src/services/auth.service.ts", "server/src/routes/auth.routes.ts"],
      },
      {
        id: "mod-atlas",
        label: "RepoAtlas Diagram",
        description: "Renders interactive architecture graph",
        filePaths: ["client/src/components/repo-atlas/RepoAtlasDiagram.tsx"],
      },
    ],
  };

  it("matches relevant modules and files from issue title, body, and labels", () => {
    const matches = matchIssueToSnapshot(
      {
        title: "Fix OAuth token refresh in auth.service.ts",
        body: "JWT refresh fails when rotating tokens.",
        labels: [{ name: "security" }],
      },
      sampleGraph,
    );

    expect(matches).toHaveLength(1);
    expect(matches[0]?.moduleId).toBe("mod-auth");
    expect(matches[0]?.relevantFiles).toContain("server/src/services/auth.service.ts");
  });

  it("returns empty array when no snapshot nodes or no matching terms exist", () => {
    expect(
      matchIssueToSnapshot({ title: "Unrelated CSS typo", body: null, labels: [] }, sampleGraph),
    ).toEqual([]);
    expect(matchIssueToSnapshot({ title: "Fix auth", body: null, labels: [] }, null)).toEqual([]);
  });
});

describe("normalizeBranchName", () => {
  it("accepts valid branch names and rejects path traversal or invalid characters", () => {
    expect(normalizeBranchName("main")).toBe("main");
    expect(normalizeBranchName("feat/my-branch_1.0")).toBe("feat/my-branch_1.0");
    expect(normalizeBranchName("")).toBeNull();
    expect(() => normalizeBranchName("../etc")).toThrow();
    expect(() => normalizeBranchName("/main")).toThrow();
    expect(() => normalizeBranchName("branch with spaces")).toThrow();
  });
});

describe("Public Architecture routes & auth isolation", () => {
  it("allows anonymous GET /api/github/public/:owner/:name/architecture without 401", async () => {
    const snapSpy = vi.spyOn(repoAtlasRepo, "latestPublicSnapshot").mockResolvedValue(null);
    const activeSpy = vi.spyOn(repoAtlasRepo, "activePublicJob").mockResolvedValue(null);
    const jobSpy = vi.spyOn(repoAtlasRepo, "latestPublicJob").mockResolvedValue(null);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ private: false, default_branch: "main" }), { status: 200 })));

    const res = await request(app).get("/api/github/public/facebook/react/architecture");

    expect(res.status).toBe(200);
    expect(res.body.repository.fullName).toBe("facebook/react");
    expect(res.body.snapshot).toBeNull();
    expect(snapSpy).toHaveBeenCalledWith("facebook", "react", "main");

    snapSpy.mockRestore();
    activeSpy.mockRestore();
    jobSpy.mockRestore();
  });

  it("loads the saved public snapshot for a selected branch without resolving a new commit", async () => {
    const savedSnapshot = { id: "saved", owner_login: "facebook", repository_name: "react-native", branch_name: "main", commit_sha: "old-commit", graph: { schemaVersion: 6 }, analysis_mode: "STATIC", created_at: new Date() };
    const snapSpy = vi.spyOn(repoAtlasRepo, "latestPublicSnapshot").mockResolvedValue(savedSnapshot as never);
    const activeSpy = vi.spyOn(repoAtlasRepo, "activePublicJob").mockResolvedValue(null);
    const jobSpy = vi.spyOn(repoAtlasRepo, "latestPublicJob").mockResolvedValue(null);
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ private: false, default_branch: "main" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    const res = await request(app).get("/api/github/public/facebook/react-native/architecture?branch=main");
    expect(res.status).toBe(200);
    expect(res.body.snapshot.commit_sha).toBe("old-commit");
    expect(snapSpy).toHaveBeenCalledWith("facebook", "react-native", "main");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    jobSpy.mockRestore();
    activeSpy.mockRestore();
    snapSpy.mockRestore();
  });

  it("still requires auth on personalized /api/github/discovery/* and connected workspace routes", async () => {
    const discoveryRes = await request(app).get("/api/github/discovery/profile");
    expect(discoveryRes.status).toBe(401);

    const workspaceRes = await request(app).get("/api/workspaces/w1/github/repositories/r1/architecture");
    expect(workspaceRes.status).toBe(401);
  });
});

const stubRepositoryLookups = () => {
  vi.spyOn(repoAtlasRepo, "expireStalePublicJobs").mockResolvedValue(undefined);
  vi.spyOn(repoAtlasRepo, "latestPublicSnapshot").mockResolvedValue(null);
  vi.spyOn(repoAtlasRepo, "activePublicJob").mockResolvedValue(null);
  vi.spyOn(repoAtlasRepo, "latestPublicJob").mockResolvedValue(null);
};

const stubGithub = (reply: (url: string) => Response | Promise<Response>) => {
  const fetchSpy = vi.fn(async (input: unknown, _init?: RequestInit) => reply(String(input)));
  vi.stubGlobal("fetch", fetchSpy);
  return fetchSpy;
};

const publicRepository = () => Response.json({ private: false, default_branch: "main" });

describe("public architecture cache", () => {
  beforeEach(stubRepositoryLookups);

  const get = (path: string) => request(app).get(`/api/github/public/${path}`);
  const architecture = (repository: string) => get(`${repository}/architecture`);

  it("asks GitHub once for 10 sequential requests", async () => {
    const github = stubGithub(publicRepository);
    for (let i = 0; i < 10; i++) expect((await architecture("cache/sequential")).status).toBe(200);
    expect(github).toHaveBeenCalledTimes(1);
  });

  it("asks GitHub once for 20 concurrent requests", async () => {
    // The delay keeps the first lookup open until every request has arrived.
    const github = stubGithub(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return publicRepository();
    });
    const responses = await Promise.all(Array.from({ length: 20 }, () => architecture("cache/concurrent")));
    expect(responses.map((res) => res.status)).toEqual(Array(20).fill(200));
    expect(github).toHaveBeenCalledTimes(1);
  });

  it("shares one entry across owner and name casing, and answers in the caller's casing", async () => {
    const github = stubGithub(publicRepository);
    for (const repository of ["Cache/Casing", "cache/casing", "CACHE/CASING"]) {
      expect((await architecture(repository)).body.repository.fullName).toBe(repository);
    }
    expect(github).toHaveBeenCalledTimes(1);
  });

  it("asks GitHub again after 300 seconds", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const github = stubGithub(publicRepository);
    await architecture("cache/ttl");
    vi.setSystemTime(Date.now() + 299_000);
    await architecture("cache/ttl");
    expect(github).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 1_000);
    await architecture("cache/ttl");
    expect(github).toHaveBeenCalledTimes(2);
  });

  it("looks the repository up before it rejects a bad branch name", async () => {
    const github = stubGithub(publicRepository);
    expect((await get("cache/bad-branch/architecture?branch=a..b")).status).toBe(400);
    expect(github).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["private repository", 404, () => Response.json({ private: true, default_branch: "main" })],
    ["repository without a private flag", 200, () => Response.json({ default_branch: "main" })],
    ["404", 404, () => Response.json({}, { status: 404 })],
    ["403", 503, () => Response.json({}, { status: 403 })],
    ["429", 503, () => Response.json({}, { status: 429 })],
    ["500", 503, () => Response.json({}, { status: 500 })],
  ])("asks GitHub again after a %s", async (label, status, reply) => {
    const github = stubGithub(reply);
    const repository = `cache/${label.replaceAll(" ", "-")}`;
    expect((await architecture(repository)).status).toBe(status);
    expect((await architecture(repository)).status).toBe(status);
    expect(github).toHaveBeenCalledTimes(2);
  });
});

describe("public issue cache", () => {
  beforeEach(stubRepositoryLookups);

  const issueOf = (path: string) => request(app).get(`/api/github/public/${path}`);
  const repoPayload = (fullName: string, extra: object = {}) => ({ private: false, default_branch: "main", full_name: fullName, html_url: `https://github.com/${fullName}`, description: "d", language: "TypeScript", stargazers_count: 7, ...extra });
  const issuePayload = (fullName: string, extra: object = {}) => ({ number: 5, title: "Title", body: "Body", state: "open", html_url: `https://github.com/${fullName}/issues/5`, repository_url: `https://api.github.com/repos/${fullName}`, labels: [{ name: "bug", color: "f00", id: 1 }], user: { login: "dev", avatar_url: "a", id: 2 }, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-02T00:00:00Z", comments: 2, ...extra });
  const stubIssue = (repository: () => Response, issue: () => Response) => stubGithub((url) => (/\/issues\/\d+$/.test(url) ? issue() : repository()));
  const stubPublicIssue = (fullName: string, repository: object = {}, issue: object = {}) =>
    stubIssue(() => Response.json(repoPayload(fullName, repository)), () => Response.json(issuePayload(fullName, issue)));

  it("makes 2 GitHub calls for 10 sequential requests", async () => {
    const github = stubPublicIssue("issue/sequential");
    for (let i = 0; i < 10; i++) expect((await issueOf("issue/sequential/issues/5")).status).toBe(200);
    expect(github).toHaveBeenCalledTimes(2);
  });

  it("makes 2 GitHub calls for 20 concurrent requests", async () => {
    // The delay keeps the first lookup open until every request has arrived.
    const github = stubGithub(async (url) => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return Response.json(url.endsWith("/issues/5") ? issuePayload("issue/concurrent") : repoPayload("issue/concurrent"));
    });
    const responses = await Promise.all(Array.from({ length: 20 }, () => issueOf("issue/concurrent/issues/5")));
    expect(responses.map((res) => res.status)).toEqual(Array(20).fill(200));
    expect(github).toHaveBeenCalledTimes(2);
  });

  it("answers a cache hit with the same bytes as the miss before it", async () => {
    const github = stubPublicIssue("issue/bytes");
    const miss = await issueOf("issue/bytes/issues/5");
    const hit = await issueOf("issue/bytes/issues/5");
    expect(hit.text).toBe(miss.text);
    expect(github).toHaveBeenCalledTimes(2);
  });

  it("builds owner, name and missing URLs from each caller's casing", async () => {
    const github = stubPublicIssue("Issue/Casing", { full_name: "Issue/Casing", html_url: undefined });
    for (const [owner, name] of [["ISSUE", "casing"], ["issue", "CASING"]]) {
      const { repository } = (await issueOf(`${owner}/${name}/issues/5`)).body;
      expect(repository).toMatchObject({ owner, name, fullName: "Issue/Casing", htmlUrl: `https://github.com/${owner}/${name}` });
    }
    expect(github).toHaveBeenCalledTimes(2);
  });

  it("stores only the fields the response uses", async () => {
    const set = vi.fn(async (..._args: unknown[]) => "OK");
    redisFake.client = { get: async () => null, set };
    stubPublicIssue("issue/fields");
    const { body } = await issueOf("issue/fields/issues/5");
    expect(set).toHaveBeenCalledTimes(1);
    const [key, text, , ttl] = set.mock.calls[0]!;
    expect([key, ttl]).toEqual(["collabspace:github-public:v1:issue:issue/fields:5", 60]);
    const { owner: _owner, name: _name, ...repository } = body.repository;
    expect(JSON.parse(text as string).value).toEqual({ repository, issue: body.issue });
  });

  it("reads the saved snapshot on every request", async () => {
    const github = stubPublicIssue("issue/snapshot");
    expect((await issueOf("issue/snapshot/issues/5")).body.architecture.hasSnapshot).toBe(false);
    vi.spyOn(repoAtlasRepo, "latestPublicSnapshot").mockResolvedValue({ commit_sha: "abc", graph: { overview: "o", nodes: [] } } as never);
    expect((await issueOf("issue/snapshot/issues/5")).body.architecture).toMatchObject({ hasSnapshot: true, commitSha: "abc", overview: "o" });
    expect(github).toHaveBeenCalledTimes(2);
  });

  it("asks GitHub again after 60 seconds", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const github = stubPublicIssue("issue/ttl");
    await issueOf("issue/ttl/issues/5");
    vi.setSystemTime(Date.now() + 59_000);
    await issueOf("issue/ttl/issues/5");
    expect(github).toHaveBeenCalledTimes(2);
    vi.setSystemTime(Date.now() + 1_000);
    await issueOf("issue/ttl/issues/5");
    expect(github).toHaveBeenCalledTimes(4);
  });

  it("does not share entries with the architecture route", async () => {
    const github = stubPublicIssue("issue/separate");
    await issueOf("issue/separate/architecture");
    await issueOf("issue/separate/issues/5");
    expect(github).toHaveBeenCalledTimes(3);
    const other = stubPublicIssue("issue/separate-too");
    await issueOf("issue/separate-too/issues/5");
    await issueOf("issue/separate-too/architecture");
    expect(other).toHaveBeenCalledTimes(3);
  });

  it("caches an issue whose repository URL differs only in casing", async () => {
    const github = stubPublicIssue("issue/url-case", {}, { repository_url: "https://api.github.com/repos/Issue/URL-Case" });
    await issueOf("issue/url-case/issues/5");
    await issueOf("issue/url-case/issues/5");
    expect(github).toHaveBeenCalledTimes(2);
  });

  it("still returns a pull request payload as an issue", async () => {
    stubPublicIssue("issue/pull", {}, { pull_request: { url: "x" } });
    expect((await issueOf("issue/pull/issues/5")).status).toBe(200);
  });

  const ok = (payload: object) => () => Response.json(payload);
  const failed = (status: number) => () => Response.json({}, { status });
  const repo = (extra: object = {}) => (fullName: string) => ok(repoPayload(fullName, extra));
  const issue = (extra: object = {}) => (fullName: string) => ok(issuePayload(fullName, extra));

  it.each([
    ["private-repository", 404, repo({ private: true }), issue()],
    ["no-private-flag", 200, repo({ private: undefined }), issue()],
    ["no-full-name", 200, repo({ full_name: undefined }), issue()],
    ["other-repository-url", 200, repo(), issue({ repository_url: "https://api.github.com/repos/issue/another" })],
    ["no-repository-url", 200, repo(), issue({ repository_url: undefined })],
    ["repository-404", 404, () => failed(404), issue()],
    ["repository-403", 503, () => failed(403), issue()],
    ["repository-429", 503, () => failed(429), issue()],
    ["repository-500", 503, () => failed(500), issue()],
    ["issue-404", 404, repo(), () => failed(404)],
    ["issue-403", 503, repo(), () => failed(403)],
    ["issue-429", 503, repo(), () => failed(429)],
    ["issue-500", 503, repo(), () => failed(500)],
  ])("asks GitHub again after %s", async (label, status, repository, payload) => {
    const github = stubIssue(repository(`issue/${label}`), payload(`issue/${label}`));
    expect((await issueOf(`issue/${label}/issues/5`)).status).toBe(status);
    expect((await issueOf(`issue/${label}/issues/5`)).status).toBe(status);
    expect(github).toHaveBeenCalledTimes(4);
  });

  it("gives both GitHub requests an 8 second timeout", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const github = stubPublicIssue("issue/signal");
    await issueOf("issue/signal/issues/5");
    expect(github.mock.calls.map(([, init]) => init?.signal instanceof AbortSignal)).toEqual([true, true]);
    expect(timeout.mock.calls).toEqual([[8_000], [8_000]]);
  });

  it.each([
    ["network failure", () => new TypeError("fetch failed")],
    ["timeout", () => new DOMException("timed out", "TimeoutError")],
  ])("answers 500 on a %s and asks again", async (label, failure) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const github = stubGithub(() => { throw failure(); });
    const path = `issue/${label.replace(" ", "-")}/issues/5`;
    for (let i = 0; i < 2; i++) {
      const res = await issueOf(path);
      expect([res.status, res.body.message]).toEqual([500, "Internal Server Error"]);
    }
    expect(github).toHaveBeenCalledTimes(4);
  });
});

describe("refresh on generate", () => {
  beforeEach(stubRepositoryLookups);

  const job = { id: "job", status: "QUEUED", stage: "QUEUED", error_message: null, commit_sha: null, created_at: new Date(), finished_at: null };
  const creation = (result: object = {}) => vi.spyOn(repoAtlasRepo, "createPublicJobUnderLimit").mockResolvedValue({ job, reused: false, rateLimited: false, ...result } as never);
  const architecture = (repository: string) => request(app).get(`/api/github/public/${repository}/architecture`);
  const generate = (repository: string) => request(app).post(`/api/github/public/${repository}/architecture/generate`);

  const stubDefaultBranch = () => {
    const state = { branch: "main" };
    const github = stubGithub(() => Response.json({ private: false, default_branch: state.branch }));
    return { state, github };
  };

  it("looks the default branch up again after a new job", async () => {
    creation();
    const { state, github } = stubDefaultBranch();
    await architecture("generate/fresh");
    state.branch = "trunk";
    expect((await architecture("generate/fresh")).body.repository.defaultBranch).toBe("main");
    expect((await generate("Generate/FRESH")).status).toBe(202);
    expect((await architecture("generate/fresh")).body.repository.defaultBranch).toBe("trunk");
    expect(github).toHaveBeenCalledTimes(2);
  });

  it("neither joins nor stores a lookup that was in flight at the time of the request", async () => {
    creation();
    let release!: (response: Response) => void;
    const held = new Promise<Response>((resolve) => { release = resolve; });
    const github = stubGithub(publicRepository);
    github.mockImplementationOnce(() => held);
    const older = architecture("generate/in-flight").then((res) => res);
    await vi.waitFor(() => expect(github).toHaveBeenCalledTimes(1));
    await generate("generate/in-flight");
    expect((await architecture("generate/in-flight")).body.repository.defaultBranch).toBe("main");
    expect(github).toHaveBeenCalledTimes(2);
    release(Response.json({ private: false, default_branch: "old" }));
    expect((await older).body.repository.defaultBranch).toBe("old");
    expect((await architecture("generate/in-flight")).body.repository.defaultBranch).toBe("main");
    expect(github).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["reused", 202, () => creation({ reused: true })],
    ["rate-limited", 429, () => creation({ job: null, rateLimited: true })],
    ["not-created", 503, () => creation({ job: null })],
    ["failed", 500, () => vi.spyOn(repoAtlasRepo, "createPublicJobUnderLimit").mockRejectedValue(new Error("database"))],
    ["conflicting", 202, () => {
      vi.spyOn(repoAtlasRepo, "activePublicJob").mockResolvedValue(job as never);
      return vi.spyOn(repoAtlasRepo, "createPublicJobUnderLimit").mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }));
    }],
  ])("keeps the entry when the job is %s", async (label, status, arrange) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    arrange();
    const { github } = stubDefaultBranch();
    await architecture(`generate/${label}`);
    expect((await generate(`generate/${label}`)).status).toBe(status);
    await architecture(`generate/${label}`);
    expect(github).toHaveBeenCalledTimes(1);
  });

  it("answers 202 when the Redis delete rejects", async () => {
    creation();
    const del = vi.fn(async () => { throw new Error("down"); });
    redisFake.client = { del };
    expect((await generate("generate/del-rejects")).status).toBe(202);
    expect(del).toHaveBeenCalledWith("collabspace:github-public:v1:repo:generate/del-rejects");
  });

  it("answers 202 after about 250 ms when the Redis delete never settles", async () => {
    creation();
    const del = vi.fn(() => new Promise<never>(() => {}));
    redisFake.client = { del };
    const started = performance.now();
    expect((await generate("generate/del-hangs")).status).toBe(202);
    const elapsed = performance.now() - started;
    expect(del).toHaveBeenCalledTimes(1);
    expect(elapsed).toBeGreaterThanOrEqual(240);
    expect(elapsed).toBeLessThan(1_000);
  });
});
