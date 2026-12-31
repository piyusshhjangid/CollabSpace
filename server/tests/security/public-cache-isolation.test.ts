import { randomBytes } from "node:crypto";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { encryptIntegrationCredentials } from "../../src/lib/integration-crypto.js";
import { createGithubRepository, createUser, createWorkspace, issueAccessToken } from "../factories.js";
import { prisma } from "../setup.js";

// A stand-in Redis that records every command on a public GitHub cache key.
const redis = vi.hoisted(() => {
  const store = new Map<string, string>();
  const touched: string[] = [];
  const touch = (command: string, key: string) => { if (key.startsWith("collabspace:github-public:")) touched.push(`${command} ${key}`); };
  const client = {
    get: async (key: string) => { touch("get", key); return store.get(key) ?? null; },
    set: async (key: string, text: string) => { touch("set", key); store.set(key, text); return "OK"; },
    del: async (key: string) => { touch("del", key); return Number(store.delete(key)); },
    eval: async () => [1, 1_000],
  };
  return { store, touched, client };
});
vi.mock("../../src/lib/redis.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/redis.js")>()),
  ensureRedisConnected: async () => redis.client,
}));

const BRANCH_SHA = "d".repeat(40);

function fakeGithub(input: string | URL) {
  const { pathname } = new URL(String(input));
  const [, , owner, name] = pathname.split("/");
  const now = new Date().toISOString();
  const reply = (body: unknown) => Promise.resolve(Response.json(body));
  if (pathname.endsWith("/comments")) return reply([]);
  if (pathname.endsWith("/issues/5")) return reply({ id: 5, number: 5, title: "Open issue", body: "Details", state: "open", comments: 0, labels: [], assignees: [], user: { login: "dev", avatar_url: "" }, html_url: `https://github.com/${owner}/${name}/issues/5`, repository_url: `https://api.github.com/repos/${owner}/${name}`, created_at: now, updated_at: now });
  if (pathname.endsWith("/branches/main")) return reply({ commit: { sha: BRANCH_SHA } });
  return reply({ private: false, default_branch: "main", full_name: `${owner}/${name}` });
}

const fetchStub = vi.fn(fakeGithub);
const pathsAsked = () => fetchStub.mock.calls.map(([url]) => new URL(String(url)).pathname);

async function createMaintainer() {
  const user = await createUser();
  await prisma.github_accounts.create({ data: { user_id: user.id, github_user_id: BigInt(randomBytes(5).readUIntBE(0, 5)), access_token_encrypted: encryptIntegrationCredentials({ accessToken: "test-token" }) } });
  const workspace = await createWorkspace(user.id);
  const repository = await createGithubRepository(workspace.id, user.id);
  await prisma.github_repository_members.create({ data: { repository_id: repository.id, user_id: user.id, role: "MAINTAINER" } });
  return { token: issueAccessToken(user.id), workspace, repository };
}

// Puts public entries for this repository in the cache, then forgets the commands that did it.
async function seedPublicEntries(name: string) {
  expect((await request(app).get(`/api/github/public/test-owner/${name}/architecture`)).status).toBe(200);
  expect((await request(app).get(`/api/github/public/test-owner/${name}/issues/5`)).status).toBe(200);
  const keys = [`collabspace:github-public:v1:repo:test-owner/${name}`, `collabspace:github-public:v1:issue:test-owner/${name}:5`];
  expect(redis.touched).toEqual(keys.flatMap((key) => [`get ${key}`, `set ${key}`]));
  redis.touched.length = 0;
  fetchStub.mockClear();
  return new Map(redis.store);
}

beforeEach(() => {
  vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "test-integration-key-of-32-characters");
  vi.stubGlobal("fetch", fetchStub);
  fetchStub.mockClear();
  redis.store.clear();
  redis.touched.length = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("routes that must not use the public GitHub cache", () => {
  it("leaves it alone in the signed-in issue detail route", async () => {
    const { token, repository } = await createMaintainer();
    const seeded = await seedPublicEntries(repository.name);

    const detail = await request(app).get(`/api/github/discovery/issues/test-owner/${repository.name}/5`).set("Authorization", `Bearer ${token}`);

    expect(detail.status).toBe(200);
    expect(pathsAsked()).toHaveLength(3);
    expect(redis.touched).toEqual([]);
    expect(redis.store).toEqual(seeded);
  });

  it("leaves it alone in the connected architecture routes and their job processing", async () => {
    const { token, workspace, repository } = await createMaintainer();
    const seeded = await seedPublicEntries(repository.name);
    const base = `/api/workspaces/${workspace.id}/github`;
    const signedIn = (method: "get" | "post", path: string) => request(app)[method](`${base}${path}`).set("Authorization", `Bearer ${token}`);

    expect((await signedIn("get", `/repositories/${repository.id}/architecture`)).status).toBe(200);
    const created = await signedIn("post", `/repositories/${repository.id}/architecture/generate`).send({ mode: "STATIC" });
    expect([created.status, created.body.reused]).toEqual([202, false]);
    expect((await signedIn("post", `/architecture/jobs/${created.body.job.id}/process`)).status).toBe(202);
    expect((await signedIn("get", `/architecture/jobs/${created.body.job.id}`)).status).toBe(200);

    expect(pathsAsked()).toEqual([`/repos/test-owner/${repository.name}`, `/repos/test-owner/${repository.name}/branches/main`]);
    expect(redis.touched).toEqual([]);
    expect(redis.store).toEqual(seeded);
  });

  it("leaves it alone in public job processing", async () => {
    const { repository } = await createMaintainer();
    const job = await prisma.repo_atlas_jobs.create({ data: { owner_login: "test-owner", repository_name: repository.name, status: "QUEUED", processing_mode: "POSTGRES" } });
    const seeded = await seedPublicEntries(repository.name);

    expect((await request(app).post(`/api/github/public/architecture/jobs/${job.id}/process`)).status).toBe(202);

    expect(pathsAsked()).toEqual([`/repos/test-owner/${repository.name}`, `/repos/test-owner/${repository.name}/branches/main`]);
    expect(redis.touched).toEqual([]);
    expect(redis.store).toEqual(seeded);
  });
});
