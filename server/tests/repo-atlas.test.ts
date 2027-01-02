import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { encryptIntegrationCredentials } from "../src/lib/integration-crypto.js";
import * as repoAtlasRepository from "../src/repositories/repo-atlas.repository.js";
import { prisma } from "./setup.js";
import { addMember, createUser, createWorkspace, issueAccessToken } from "./factories.js";

const EMPTY_GRAPH = (overview: string) => ({
  schemaVersion: 2,
  overview,
  nodes: [],
  edges: [],
  externalDependencies: [],
  warnings: [],
  stats: { filesAnalyzed: 0, filesSkipped: 0, importCount: 0, truncated: false },
});

async function repositoryFixture() {
  const maintainer = await createUser({ name: "Architecture Maintainer" });
  const member = await createUser({ name: "Architecture Contributor" });
  const nonmember = await createUser({ name: "Workspace-only Member" });
  const workspace = await createWorkspace(maintainer.id, "Architecture map tests");
  await addMember(member.id, workspace.id, "MEMBER");
  await addMember(nonmember.id, workspace.id, "MEMBER");
  const repository = await prisma.github_repositories.create({ data: {
    workspace_id: workspace.id,
    connected_by: maintainer.id,
    github_id: BigInt(970000000000 + Math.floor(Math.random() * 1000000)),
    owner_login: "repo-atlas-owner",
    name: "private-map-test",
    full_name: "repo-atlas-owner/private-map-test",
    visibility: "private",
    html_url: "https://github.com/repo-atlas-owner/private-map-test",
  } });
  await prisma.github_repository_members.create({ data: { repository_id: repository.id, user_id: maintainer.id, role: "MAINTAINER" } });
  return { maintainer, member, nonmember, workspace, repository, maintainerToken: issueAccessToken(maintainer.id), memberToken: issueAccessToken(member.id), nonmemberToken: issueAccessToken(nonmember.id) };
}

describe("RepoAtlas API access boundaries", () => {
  it("allows repository members and hides private architecture from other workspace members", async () => {
    const fixture = await repositoryFixture();
    await prisma.github_repository_members.create({ data: { repository_id: fixture.repository.id, user_id: fixture.member.id, role: "CONTRIBUTOR" } });
    const allowed = await request(app).get(`/api/workspaces/${fixture.workspace.id}/github/repositories/${fixture.repository.id}/architecture`).set("Authorization", `Bearer ${fixture.memberToken}`);
    expect(allowed.status).toBe(200);
    expect(allowed.body.snapshot).toBeNull();

    const denied = await request(app).get(`/api/workspaces/${fixture.workspace.id}/github/repositories/${fixture.repository.id}/architecture`).set("Authorization", `Bearer ${fixture.nonmemberToken}`);
    expect(denied.status).toBe(404);
  });

  it("hides a job from a user who has not joined its repository", async () => {
    const fixture = await repositoryFixture();
    const job = await prisma.repo_atlas_jobs.create({ data: { repository_id: fixture.repository.id, workspace_id: fixture.workspace.id, requested_by: fixture.maintainer.id, owner_login: fixture.repository.owner_login, repository_name: fixture.repository.name, status: "FAILED", stage: "FAILED" } });
    const denied = await request(app).get(`/api/workspaces/${fixture.workspace.id}/github/architecture/jobs/${job.id}`).set("Authorization", `Bearer ${fixture.memberToken}`);
    expect(denied.status).toBe(404);
  });

  it("serves only a stored public snapshot from the public route", async () => {
    const fixture = await repositoryFixture();
    const githubFetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ private: false, default_branch: "main" }), { status: 200, headers: { "content-type": "application/json" } }));
    const graph = { schemaVersion: 2, overview: "Fixture map", nodes: [], edges: [], externalDependencies: [], warnings: [], stats: { filesAnalyzed: 0, filesSkipped: 0, importCount: 0, truncated: false } };
    try {
      await prisma.repo_atlas_snapshots.create({ data: { owner_login: "public-owner", repository_name: "sample", branch_name: "main", commit_sha: "a".repeat(40), graph, warnings: [] } });
      const response = await request(app).get("/api/github/public/public-owner/sample/architecture").set("Authorization", `Bearer ${fixture.maintainerToken}`);
      expect(response.status).toBe(200);
      expect(response.body.snapshot.graph.overview).toBe("Fixture map");
    } finally {
      githubFetch.mockRestore();
    }
  });

  it("looks up metadata and the branch head in job processing while the public lookup is cached", async () => {
    const github = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => String(input).includes("/branches/")
      ? Response.json({ commit: { sha: "c".repeat(40) } })
      : Response.json({ private: false, default_branch: "main" }));
    const pathsAsked = () => github.mock.calls.map(([url]) => new URL(String(url)).pathname);
    try {
      const path = "/api/github/public/public-owner/queued/architecture";
      const created = await request(app).post(`${path}/generate`).send({ mode: "STATIC" });
      await request(app).get(path);
      await request(app).get(path);
      expect(pathsAsked()).toEqual(["/repos/public-owner/queued"]);
      github.mockClear();
      const processed = await request(app).post(`/api/github/public/architecture/jobs/${created.body.job.id}/process`);
      expect(processed.status).toBe(202);
      expect(pathsAsked()).toEqual(["/repos/public-owner/queued", "/repos/public-owner/queued/branches/main"]);
    } finally {
      github.mockRestore();
    }
  });

  it("rejects malformed public repository names", async () => {
    const fixture = await repositoryFixture();
    const response = await request(app).get("/api/github/public/bad!owner/sample/architecture").set("Authorization", `Bearer ${fixture.maintainerToken}`);
    expect(response.status).toBe(400);
  });

  it("persists issue-to-code links and rejects unsafe export paths", async () => {
    const fixture = await repositoryFixture();
    const issue = await prisma.github_issues.create({ data: { repository_id: fixture.repository.id, github_id: BigInt(990000000000 + Math.floor(Math.random() * 1000000)), number: 77, title: "Trace the API flow", state: "open", created_at: new Date(), updated_at: new Date(), html_url: "https://github.com/repo-atlas-owner/private-map-test/issues/77" } });
    const base = `/api/workspaces/${fixture.workspace.id}/github/repositories/${fixture.repository.id}`;
    const saved = await request(app).put(`${base}/issues/${issue.number}/code-links`).set("Authorization", `Bearer ${fixture.maintainerToken}`).send({ links: [{ moduleId: "server/src", filePath: "server/src/index.ts" }] });
    expect(saved.status).toBe(200);
    expect(saved.body.links).toHaveLength(1);
    const read = await request(app).get(`${base}/issues/${issue.number}/code-links`).set("Authorization", `Bearer ${fixture.maintainerToken}`);
    expect(read.body.links[0].file_path).toBe("server/src/index.ts");
    const unsafe = await request(app).post(`${base}/architecture/export`).set("Authorization", `Bearer ${fixture.maintainerToken}`).send({ paths: ["../.env"] });
    expect(unsafe.status).toBe(400);
    await prisma.github_repository_members.create({ data: { repository_id: fixture.repository.id, user_id: fixture.member.id, role: "CONTRIBUTOR" } });
    const privateExport = await request(app).post(`${base}/architecture/export`).set("Authorization", `Bearer ${fixture.memberToken}`).send({ paths: ["server/src/index.ts"] });
    expect(privateExport.status).toBe(403);
  });

  it("protects stale-looking POSTGRES QUEUED jobs waiting on next_retry_at from legacy cleanup", async () => {
    const fixture = await repositoryFixture();
    const oldDate = new Date(Date.now() - 10 * 60 * 1000);
    const futureRetryAt = new Date(Date.now() + 60 * 60 * 1000);
    const postgresJob = await prisma.repo_atlas_jobs.create({
      data: {
        repository_id: fixture.repository.id,
        workspace_id: fixture.workspace.id,
        requested_by: fixture.maintainer.id,
        owner_login: fixture.repository.owner_login,
        repository_name: fixture.repository.name,
        active_key: `connected:${fixture.repository.id}`,
        processing_mode: "POSTGRES",
        status: "QUEUED",
        stage: "RETRYING",
        next_retry_at: futureRetryAt,
        attempt_count: 1,
        retry_limit: 4,
        created_at: oldDate,
        updated_at: oldDate,
      },
    });

    const getRes = await request(app)
      .get(`/api/workspaces/${fixture.workspace.id}/github/repositories/${fixture.repository.id}/architecture`)
      .set("Authorization", `Bearer ${fixture.maintainerToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.job.id).toBe(postgresJob.id);
    expect(getRes.body.job.status).toBe("QUEUED");
    expect(getRes.body.job.stage).toBe("RETRYING");

    const refreshed = await prisma.repo_atlas_jobs.findUnique({ where: { id: postgresJob.id } });
    expect(refreshed?.status).toBe("QUEUED");
    expect(refreshed?.active_key).toBe(`connected:${fixture.repository.id}`);
    expect(refreshed?.next_retry_at?.toISOString()).toBe(futureRetryAt.toISOString());
    expect(refreshed?.attempt_count).toBe(1);
  });

  it("expires stale LEGACY_REDIS QUEUED jobs so they are not returned or reused as active", async () => {
    const fixture = await repositoryFixture();
    const staleDate = new Date(Date.now() - 10 * 60 * 1000);
    const staleJob = await prisma.repo_atlas_jobs.create({
      data: {
        repository_id: fixture.repository.id,
        workspace_id: fixture.workspace.id,
        requested_by: fixture.maintainer.id,
        owner_login: fixture.repository.owner_login,
        repository_name: fixture.repository.name,
        active_key: `connected:${fixture.repository.id}`,
        processing_mode: "LEGACY_REDIS",
        status: "QUEUED",
        stage: "QUEUED",
        created_at: staleDate,
      },
    });

    const getRes = await request(app)
      .get(`/api/workspaces/${fixture.workspace.id}/github/repositories/${fixture.repository.id}/architecture`)
      .set("Authorization", `Bearer ${fixture.maintainerToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.job.id).toBe(staleJob.id);
    expect(getRes.body.job.status).toBe("FAILED");
    expect(getRes.body.job.stage).toBe("WORKER_UNAVAILABLE");
    expect(getRes.body.job.finished_at).not.toBeNull();

    const refreshed = await prisma.repo_atlas_jobs.findUnique({ where: { id: staleJob.id } });
    expect(refreshed?.active_key).toBeNull();
  });

  it("recovers expired POSTGRES RUNNING leases without marking them WORKER_UNAVAILABLE", async () => {
    const fixture = await repositoryFixture();
    const expiredLease = new Date(Date.now() - 60 * 1000);
    const job = await prisma.repo_atlas_jobs.create({
      data: {
        repository_id: fixture.repository.id,
        workspace_id: fixture.workspace.id,
        requested_by: fixture.maintainer.id,
        owner_login: fixture.repository.owner_login,
        repository_name: fixture.repository.name,
        active_key: `connected:${fixture.repository.id}`,
        processing_mode: "POSTGRES",
        status: "RUNNING",
        stage: "ANALYZING_FILES",
        attempt_count: 1,
        retry_limit: 4,
        lease_owner: "test-worker",
        lease_expires_at: expiredLease,
        created_at: new Date(Date.now() - 10 * 60 * 1000),
      },
    });

    const getRes = await request(app)
      .get(`/api/workspaces/${fixture.workspace.id}/github/repositories/${fixture.repository.id}/architecture`)
      .set("Authorization", `Bearer ${fixture.maintainerToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.job.id).toBe(job.id);
    expect(getRes.body.job.status).toBe("QUEUED");
    expect(getRes.body.job.stage).toBe("RETRYING");

    const refreshed = await prisma.repo_atlas_jobs.findUnique({ where: { id: job.id } });
    expect(refreshed?.lease_owner).toBeNull();
    expect(refreshed?.lease_expires_at).toBeNull();
    expect(refreshed?.next_retry_at).not.toBeNull();
  });

  it("protects public POSTGRES jobs and expires stale LEGACY_REDIS jobs in createPublicJobUnderLimit", async () => {
    const fixture = await repositoryFixture();
    const staleDate = new Date(Date.now() - 10 * 60 * 1000);
    const activeKey = "public:pg-owner/pg-repo:main";
    const postgresJob = await prisma.repo_atlas_jobs.create({
      data: {
        repository_id: null,
        requested_by: fixture.maintainer.id,
        owner_login: "pg-owner",
        repository_name: "pg-repo",
        branch_name: "main",
        active_key: activeKey,
        processing_mode: "POSTGRES",
        status: "QUEUED",
        stage: "RETRYING",
        next_retry_at: new Date(Date.now() + 60 * 60 * 1000),
        created_at: staleDate,
        updated_at: staleDate,
      },
    });

    const reusedResult = await repoAtlasRepository.createPublicJobUnderLimit({
      userId: fixture.maintainer.id,
      rateLimitKey: fixture.maintainer.id,
      owner: "pg-owner",
      name: "pg-repo",
      branch: "main",
      geminiConsent: false,
      since: new Date(Date.now() - 60 * 60 * 1000),
      limit: 5,
    });
    expect(reusedResult.reused).toBe(true);
    expect(reusedResult.job?.id).toBe(postgresJob.id);

    const legacyActiveKey = "public:legacy-owner/legacy-repo:main";
    const legacyJob = await prisma.repo_atlas_jobs.create({
      data: {
        repository_id: null,
        requested_by: fixture.maintainer.id,
        owner_login: "legacy-owner",
        repository_name: "legacy-repo",
        branch_name: "main",
        active_key: legacyActiveKey,
        processing_mode: "LEGACY_REDIS",
        status: "QUEUED",
        stage: "QUEUED",
        created_at: staleDate,
      },
    });

    const replacedResult = await repoAtlasRepository.createPublicJobUnderLimit({
      userId: fixture.maintainer.id,
      rateLimitKey: fixture.maintainer.id,
      owner: "legacy-owner",
      name: "legacy-repo",
      branch: "main",
      geminiConsent: false,
      since: new Date(Date.now() - 60 * 60 * 1000),
      limit: 5,
    });
    expect(replacedResult.reused).toBe(false);
    expect(replacedResult.job?.processing_mode).toBe("POSTGRES");

    const expiredLegacy = await prisma.repo_atlas_jobs.findUnique({ where: { id: legacyJob.id } });
    expect(expiredLegacy?.status).toBe("FAILED");
    expect(expiredLegacy?.stage).toBe("WORKER_UNAVAILABLE");
    expect(expiredLegacy?.active_key).toBeNull();
  });

  it("allows retrying after a failed job by creating a new POSTGRES job", async () => {
    const fixture = await repositoryFixture();
    await prisma.repo_atlas_jobs.create({
      data: {
        repository_id: fixture.repository.id,
        workspace_id: fixture.workspace.id,
        requested_by: fixture.maintainer.id,
        owner_login: fixture.repository.owner_login,
        repository_name: fixture.repository.name,
        status: "FAILED",
        stage: "FAILED",
        error_message: "Temporary worker failure",
        finished_at: new Date(),
      },
    });

    const response = await request(app)
      .post(`/api/workspaces/${fixture.workspace.id}/github/repositories/${fixture.repository.id}/architecture/generate`)
      .set("Authorization", `Bearer ${fixture.maintainerToken}`)
      .send({ mode: "STATIC" });
    expect(response.status).toBe(202);
    expect(response.body.reused).toBe(false);
    expect(response.body.job.status).toBe("QUEUED");
    expect(response.body.job.processing_mode).toBe("POSTGRES");
  });

  it("rejects private repositories on public GET without leaking snapshots or caching", async () => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "test-integration-key-of-32-characters");
    const privateToken = "secret-maintainer-token-get";
    const privateOverview = "TOP_SECRET_PRIVATE_OVERVIEW_GET";
    const fixture = await repositoryFixture();
    await prisma.github_accounts.create({
      data: {
        user_id: fixture.maintainer.id,
        github_user_id: BigInt(randomBytes(5).readUIntBE(0, 5)),
        access_token_encrypted: encryptIntegrationCredentials({ accessToken: privateToken }),
      },
    });
    const privateRepo = await prisma.github_repositories.create({
      data: {
        workspace_id: fixture.workspace.id,
        connected_by: fixture.maintainer.id,
        github_id: BigInt(980000000000 + Math.floor(Math.random() * 1000000)),
        owner_login: "priv-get-owner",
        name: "secret-repo",
        full_name: "priv-get-owner/secret-repo",
        visibility: "private",
        html_url: "https://github.com/priv-get-owner/secret-repo",
      },
    });
    await prisma.repo_atlas_snapshots.create({
      data: {
        repository_id: privateRepo.id,
        workspace_id: fixture.workspace.id,
        owner_login: "priv-get-owner",
        repository_name: "secret-repo",
        branch_name: "main",
        commit_sha: "e".repeat(40),
        graph: EMPTY_GRAPH(privateOverview),
        warnings: [],
      },
    });

    const githubFetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({ private: true, default_branch: "main" }),
    );
    try {
      const anonRes = await request(app).get("/api/github/public/priv-get-owner/secret-repo/architecture");
      expect(anonRes.status).toBe(404);
      expect(JSON.stringify(anonRes.body)).not.toContain(privateOverview);
      expect(JSON.stringify(anonRes.body)).not.toContain(privateToken);
      expect(anonRes.body.snapshot).toBeUndefined();

      const nonmemberRes = await request(app)
        .get("/api/github/public/priv-get-owner/secret-repo/architecture")
        .set("Authorization", `Bearer ${fixture.nonmemberToken}`);
      expect(nonmemberRes.status).toBe(404);
      expect(JSON.stringify(nonmemberRes.body)).not.toContain(privateOverview);
      expect(JSON.stringify(nonmemberRes.body)).not.toContain(privateToken);

      // Private repository metadata must not be cached across requests.
      expect(githubFetch).toHaveBeenCalledTimes(2);
      for (const [, init] of githubFetch.mock.calls) {
        const headers = new Headers((init as RequestInit | undefined)?.headers);
        expect(headers.get("authorization") ?? "").not.toContain(privateToken);
      }
    } finally {
      githubFetch.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it("rejects private repositories during public generate job processing without leaking data or tokens", async () => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "test-integration-key-of-32-characters");
    const privateToken = "secret-maintainer-token-post";
    const privateOverview = "TOP_SECRET_PRIVATE_OVERVIEW_POST";
    const fixture = await repositoryFixture();
    await prisma.github_accounts.create({
      data: {
        user_id: fixture.maintainer.id,
        github_user_id: BigInt(randomBytes(5).readUIntBE(0, 5)),
        access_token_encrypted: encryptIntegrationCredentials({ accessToken: privateToken }),
      },
    });
    const privateRepo = await prisma.github_repositories.create({
      data: {
        workspace_id: fixture.workspace.id,
        connected_by: fixture.maintainer.id,
        github_id: BigInt(981000000000 + Math.floor(Math.random() * 1000000)),
        owner_login: "priv-post-owner",
        name: "secret-gen-repo",
        full_name: "priv-post-owner/secret-gen-repo",
        visibility: "private",
        html_url: "https://github.com/priv-post-owner/secret-gen-repo",
      },
    });
    await prisma.repo_atlas_snapshots.create({
      data: {
        repository_id: privateRepo.id,
        workspace_id: fixture.workspace.id,
        owner_login: "priv-post-owner",
        repository_name: "secret-gen-repo",
        branch_name: "main",
        commit_sha: "f".repeat(40),
        graph: EMPTY_GRAPH(privateOverview),
        warnings: [],
      },
    });

    const githubFetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({ private: true, default_branch: "main" }),
    );
    try {
      const created = await request(app)
        .post("/api/github/public/priv-post-owner/secret-gen-repo/architecture/generate")
        .send({ mode: "STATIC" });
      expect(created.status).toBe(202);
      expect(JSON.stringify(created.body)).not.toContain(privateOverview);
      expect(JSON.stringify(created.body)).not.toContain(privateToken);

      const processed = await request(app)
        .post(`/api/github/public/architecture/jobs/${created.body.job.id}/process`);
      expect(processed.status).toBe(202);
      expect(processed.body.job.status).toBe("FAILED");
      expect(processed.body.job.stage).toBe("FAILED");
      expect(processed.body.job.error_message).toBe("PUBLIC_REPOSITORY_ONLY");
      expect(processed.body.snapshot).toBeNull();
      expect(JSON.stringify(processed.body)).not.toContain(privateOverview);
      expect(JSON.stringify(processed.body)).not.toContain(privateToken);

      for (const [, init] of githubFetch.mock.calls) {
        const headers = new Headers((init as RequestInit | undefined)?.headers);
        expect(headers.get("authorization") ?? "").not.toContain(privateToken);
      }

      const storedJob = await prisma.repo_atlas_jobs.findUnique({ where: { id: created.body.job.id } });
      expect(storedJob?.snapshot_id).toBeNull();
      expect(storedJob?.active_key).toBeNull();
    } finally {
      githubFetch.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it("isolates public snapshots and queued job commit SHAs across branches", async () => {
    const mainSha = "1".repeat(40);
    const developSha = "2".repeat(40);
    const owner = "branch-cache-owner";
    const repo = "multi-branch";

    await prisma.repo_atlas_snapshots.createMany({
      data: [
        {
          owner_login: owner,
          repository_name: repo,
          branch_name: "main",
          commit_sha: mainSha,
          graph: EMPTY_GRAPH("Main branch map"),
          warnings: [],
        },
        {
          owner_login: owner,
          repository_name: repo,
          branch_name: "develop",
          commit_sha: developSha,
          graph: EMPTY_GRAPH("Develop branch map"),
          warnings: [],
        },
      ],
    });
    const mainJob = await prisma.repo_atlas_jobs.create({
      data: {
        owner_login: owner,
        repository_name: repo,
        branch_name: "main",
        active_key: `public:${owner}/${repo}:main`,
        processing_mode: "POSTGRES",
        status: "QUEUED",
        stage: "QUEUED",
      },
    });

    const jobOwner = "branch-job-owner";
    const jobRepo = "branch-job-repo";
    const githubFetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const { pathname } = new URL(String(input));
      if (pathname.endsWith("/branches/main")) return Response.json({ commit: { sha: mainSha } });
      if (pathname.endsWith("/branches/develop")) return Response.json({ commit: { sha: developSha } });
      return Response.json({ private: false, default_branch: "main" });
    });
    try {
      const mainRes = await request(app).get(`/api/github/public/${owner}/${repo}/architecture?branch=main`);
      expect(mainRes.status).toBe(200);
      expect(mainRes.body.repository.branch).toBe("main");
      expect(mainRes.body.snapshot.commit_sha).toBe(mainSha);
      expect(mainRes.body.snapshot.graph.overview).toBe("Main branch map");
      expect(mainRes.body.job?.id).toBe(mainJob.id);

      const developRes = await request(app).get(`/api/github/public/${owner}/${repo}/architecture?branch=develop`);
      expect(developRes.status).toBe(200);
      expect(developRes.body.repository.branch).toBe("develop");
      expect(developRes.body.snapshot.commit_sha).toBe(developSha);
      expect(developRes.body.snapshot.graph.overview).toBe("Develop branch map");
      expect(developRes.body.job).toBeNull();

      const uncachedRes = await request(app).get(`/api/github/public/${owner}/${repo}/architecture?branch=feature-uncached`);
      expect(uncachedRes.status).toBe(200);
      expect(uncachedRes.body.repository.branch).toBe("feature-uncached");
      expect(uncachedRes.body.snapshot).toBeNull();
      expect(uncachedRes.body.job).toBeNull();

      const mainCreated = await request(app)
        .post(`/api/github/public/${jobOwner}/${jobRepo}/architecture/generate`)
        .send({ branch: "main", mode: "STATIC" });
      const developCreated = await request(app)
        .post(`/api/github/public/${jobOwner}/${jobRepo}/architecture/generate`)
        .send({ branch: "develop", mode: "STATIC" });
      expect(mainCreated.status).toBe(202);
      expect(developCreated.status).toBe(202);
      expect(mainCreated.body.reused).toBe(false);
      expect(developCreated.body.reused).toBe(false);
      expect(developCreated.body.job.id).not.toBe(mainCreated.body.job.id);

      const mainProcessed = await request(app)
        .post(`/api/github/public/architecture/jobs/${mainCreated.body.job.id}/process`);
      const developProcessed = await request(app)
        .post(`/api/github/public/architecture/jobs/${developCreated.body.job.id}/process`);
      expect(mainProcessed.status).toBe(202);
      expect(developProcessed.status).toBe(202);
      expect(mainProcessed.body.job.commit_sha).toBe(mainSha);
      expect(developProcessed.body.job.commit_sha).toBe(developSha);
    } finally {
      githubFetch.mockRestore();
    }
  });

  // Keep last: exercises the in-memory per-IP rate limiter for public architecture generation.
  it("returns 429 with Retry-After when anonymous public generation rate limit is exhausted", async () => {
    let sawAccepted = false;
    let limitedResponse: request.Response | undefined;

    for (let attempt = 1; attempt <= 12; attempt += 1) {
      const response = await request(app)
        .post(`/api/github/public/rate-limit-owner/repo-${attempt}/architecture/generate`)
        .send({ mode: "STATIC" });
      if (response.status === 202) {
        sawAccepted = true;
        continue;
      }
      if (response.status === 429) {
        limitedResponse = response;
        break;
      }
      throw new Error(`Unexpected status ${response.status} on attempt ${attempt}: ${JSON.stringify(response.body)}`);
    }

    expect(sawAccepted).toBe(true);
    expect(limitedResponse).toBeDefined();
    expect(limitedResponse!.status).toBe(429);
    expect(limitedResponse!.headers["ratelimit-limit"]).toBe("10");
    expect(limitedResponse!.headers["ratelimit-remaining"]).toBe("0");

    const retryAfter = Number(limitedResponse!.headers["retry-after"]);
    const resetSeconds = Number(limitedResponse!.headers["ratelimit-reset"]);
    expect(Number.isInteger(retryAfter) && retryAfter > 0).toBe(true);
    expect(retryAfter).toBe(resetSeconds);
    expect(limitedResponse!.body).toEqual({
      success: false,
      message: "Too many requests. Please try again later.",
    });
  });
});
