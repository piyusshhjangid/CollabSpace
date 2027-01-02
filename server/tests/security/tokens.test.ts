import { createHash } from "node:crypto";
import jwt from "jsonwebtoken";
import { describe, expect, it, vi } from "vitest";
import request from "supertest";
import app from "../../src/app.js";
import { hasLiveRefreshToken } from "../../src/repositories/refreshToken.repository.js";
import { writeAuditLog } from "../../src/services/audit.service.js";
import { issueUserSession } from "../../src/services/auth.service.js";
import { prisma } from "../setup.js";
import {
  createRefreshToken,
  createTwoTenantFixture,
  createUser,
  issueAccessToken,
} from "../factories.js";

vi.mock("../../src/services/audit.service.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../src/services/audit.service.js")>();
  return { ...original, writeAuditLog: vi.fn(original.writeAuditLog) };
});

vi.mock("../../src/repositories/refreshToken.repository.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../src/repositories/refreshToken.repository.js")>();
  return { ...original, hasLiveRefreshToken: vi.fn(original.hasLiveRefreshToken) };
});

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

const refresh = (refreshToken: string) =>
  request(app).post("/auth/refresh").send({ refreshToken });

const logout = (refreshToken: string) =>
  request(app).post("/auth/logout").send({ refreshToken });

const rotate = async (refreshToken: string): Promise<string> => {
  const response = await refresh(refreshToken);
  expect(response.status).toBe(200);
  return response.body.data.refreshToken;
};

const liveTokens = (userId: string) =>
  prisma.refresh_tokens.findMany({ where: { user_id: userId, revoked_at: null } });

const auditRows = (action: string) =>
  prisma.audit_log.findMany({ where: { action } });

/** A session rotated twice: R1 and R2 are revoked, R3 is live. */
async function createChain() {
  const user = await createUser();
  const first = (await createRefreshToken(user.id)).token;
  const second = await rotate(first);
  const third = await rotate(second);
  return { user, first, second, third };
}

// Holds one token row locked so that `first`, then `second`, are queued behind it in that order.
async function raceBehindRowLock(
  token: string,
  first: () => request.Test,
  second: () => request.Test,
) {
  const waitForBlocked = (expected: number) =>
    vi.waitFor(async () => {
      const [row] = await prisma.$queryRaw<Array<{ blocked: number }>>`
        SELECT count(*)::int AS blocked FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'
      `;
      expect(row?.blocked).toBe(expected);
    }, { timeout: 3000 });

  const requests: Array<PromiseLike<request.Response>> = [];
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM refresh_tokens WHERE token_hash = ${sha256(token)} FOR UPDATE`;
    // supertest only sends once .then is called
    requests.push(first().then((response) => response));
    await waitForBlocked(1);
    requests.push(second().then((response) => response));
    await waitForBlocked(2);
  }, { timeout: 10_000 });
  return Promise.all(requests);
}

describe("authentication token security", () => {
  it("rejects an expired access token", async () => {
    const fixture = await createTwoTenantFixture();

    const expiredToken = issueAccessToken(
      fixture.userA.id,
      "-1s",
    );

    const response = await request(app)
      .get(`/api/workspaces/${fixture.workspaceA.id}/me`)
      .set("Authorization", `Bearer ${expiredToken}`);

    expect(response.status).toBe(401);
  });

  it("rejects a tampered access token", async () => {
    const fixture = await createTwoTenantFixture();

    const token = issueAccessToken(fixture.userA.id);
    const parts = token.split(".");

    expect(parts).toHaveLength(3);

    const signature = parts[2] ?? "";

    const replacement =
      signature.charAt(0) === "a" ? "b" : "a";

    parts[2] = replacement + signature.slice(1);

    const tamperedToken = parts.join(".");

    const response = await request(app)
      .get(`/api/workspaces/${fixture.workspaceA.id}/me`)
      .set("Authorization", `Bearer ${tamperedToken}`);

    expect(response.status).toBe(401);
  });

  it("rejects an expired refresh token", async () => {
    const fixture = await createTwoTenantFixture();

    const refreshToken = await createRefreshToken(
      fixture.userA.id,
      {
        expiresAt: new Date(Date.now() - 1000),
      },
    );

    const response = await request(app)
      .post("/auth/refresh")
      .send({
        refreshToken: refreshToken.token,
      });

    expect(response.status).toBe(401);
  });

  it("rejects a revoked refresh token", async () => {
    const fixture = await createTwoTenantFixture();

    const refreshToken = await createRefreshToken(
      fixture.userA.id,
      {
        revokedAt: new Date(),
      },
    );

    const response = await request(app)
      .post("/auth/refresh")
      .send({
        refreshToken: refreshToken.token,
      });

    expect(response.status).toBe(401);
  });

  it("allows a valid refresh token once", async () => {
    const fixture = await createTwoTenantFixture();

    const refreshToken = await createRefreshToken(
      fixture.userA.id,
    );

    const response = await request(app)
      .post("/auth/refresh")
      .send({
        refreshToken: refreshToken.token,
      });

    expect(response.status).toBe(200);
    expect(response.body?.data?.accessToken).toBeTruthy();
  });

  it("rejects refresh-token replay after the first successful refresh", async () => {
    const fixture = await createTwoTenantFixture();

    const refreshToken = await createRefreshToken(
      fixture.userA.id,
    );

    const first = await request(app)
      .post("/auth/refresh")
      .send({
        refreshToken: refreshToken.token,
      });

    expect(first.status).toBe(200);

    const storedAfterFirst = await prisma.refresh_tokens.findUnique({
      where: {
        token_hash: sha256(refreshToken.token),
      },
    });

    const second = await request(app)
      .post("/auth/refresh")
      .send({
        refreshToken: refreshToken.token,
      });

    expect(second.status).toBe(401);

    expect(storedAfterFirst?.revoked_at).not.toBeNull();
  });

  it("rejects refresh after logout", async () => {
    const fixture = await createTwoTenantFixture();

    const refreshToken = await createRefreshToken(
      fixture.userA.id,
    );

    const logout = await request(app)
      .post("/auth/logout")
      .send({
        refreshToken: refreshToken.token,
      });

    expect(logout.status).toBe(200);

    const refresh = await request(app)
      .post("/auth/refresh")
      .send({
        refreshToken: refreshToken.token,
      });

    expect(refresh.status).toBe(401);
  });

  it("stores only the digest of an issued refresh token", async () => {
    const user = await createUser();
    const session = await issueUserSession(user);

    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`SELECT * FROM refresh_tokens`;

    expect(rows).toHaveLength(1);
    expect(rows[0]?.token_hash).toBe(sha256(session.refreshToken));
    expect(Object.values(rows[0]!).join(" ")).not.toContain(session.refreshToken);
    expect((await refresh(sha256(session.refreshToken))).status).toBe(401);
  });

  it("rotates within one family and leaves one live token", async () => {
    const { user, third } = await createChain();

    const rows = await prisma.refresh_tokens.findMany({ where: { user_id: user.id } });

    expect(rows).toHaveLength(3);
    expect(new Set(rows.map((row) => row.family_id)).size).toBe(1);
    expect((await liveTokens(user.id)).map((row) => row.token_hash)).toEqual([sha256(third)]);
  });

  it.each([
    ["the parent", "second"],
    ["an older ancestor", "first"],
  ] as const)("revokes the session when %s is replayed", async (_label, replayed) => {
    const chain = await createChain();
    const otherSession = (await createRefreshToken(chain.user.id)).token;

    const replay = await refresh(chain[replayed]);

    expect(replay.status).toBe(401);
    expect(replay.body.message).toBe("Invalid refresh token");
    expect((await refresh(chain.third)).status).toBe(401);
    expect((await refresh(chain[replayed])).status).toBe(401);
    expect(await auditRows("AUTH_REFRESH_TOKEN_REUSE")).toEqual([
      expect.objectContaining({
        actor_id: chain.user.id,
        target_id: chain.user.id,
        target_type: "USER",
        metadata: {},
      }),
    ]);
    expect((await refresh(otherSession)).status).toBe(200);
  });

  it.each([
    ["the current token", "third"],
    ["an already rotated token", "first"],
  ] as const)("ends the session on logout with %s", async (_label, presented) => {
    const chain = await createChain();
    const otherSession = (await createRefreshToken(chain.user.id)).token;
    const loggedOut = { success: true, message: "Logged out successfully", data: null };

    for (const token of [chain[presented], chain[presented], "unknown-token"]) {
      const response = await logout(token);
      expect(response.status).toBe(200);
      expect(response.body).toEqual(loggedOut);
    }

    expect(await auditRows("AUTH_LOGOUT")).toHaveLength(1);
    expect((await refresh(chain.third)).status).toBe(401);
    expect((await refresh(otherSession)).status).toBe(200);
  });

  it("does not report reuse when a logged-out token is replayed", async () => {
    const user = await createUser();
    const { token } = await createRefreshToken(user.id);
    await logout(token);

    expect((await refresh(token)).status).toBe(401);
    expect(await auditRows("AUTH_REFRESH_TOKEN_REUSE")).toEqual([]);
  });

  it("leaves the rest of the family alone when an expired token is presented", async () => {
    const user = await createUser();
    const familyId = "11111111-1111-4111-8111-111111111111";
    const expired = await createRefreshToken(user.id, { familyId, expiresAt: new Date(Date.now() - 1000) });
    await createRefreshToken(user.id, { familyId });

    expect((await refresh(expired.token)).status).toBe(401);
    expect(await liveTokens(user.id)).toHaveLength(2);
    expect(await auditRows("AUTH_REFRESH_TOKEN_REUSE")).toEqual([]);
  });

  it("still rejects and revokes when the reuse audit entry cannot be saved", async () => {
    const chain = await createChain();
    vi.mocked(writeAuditLog).mockRejectedValueOnce(new Error("audit unavailable"));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

    const replay = await refresh(chain.first);
    const logged = errorLog.mock.calls.flat();
    errorLog.mockRestore();

    expect(replay.status).toBe(401);
    expect(replay.body.message).toBe("Invalid refresh token");
    expect(logged).toEqual(["Unable to record refresh token reuse"]);
    expect(await liveTokens(chain.user.id)).toEqual([]);
  });

  it("treats simultaneous use of one token as reuse", async () => {
    const user = await createUser();
    const { token } = await createRefreshToken(user.id);

    const responses = await Promise.all(Array.from({ length: 10 }, () => refresh(token)));

    expect(responses.map((response) => response.status).sort()).toEqual([200, ...Array<number>(9).fill(401)]);
    expect(await liveTokens(user.id)).toEqual([]);
    expect(await auditRows("AUTH_REFRESH_TOKEN_REUSE")).toHaveLength(1);
  });

  it.each([
    ["a replay of an older token", refresh, "first", 401],
    ["a logout with an older token", logout, "first", 200],
    ["a second use of the same token", refresh, "second", 401],
  ] as const)("leaves nothing live when %s arrives during a rotation", async (_label, end, presented, endStatus) => {
    const user = await createUser();
    const first = (await createRefreshToken(user.id)).token;
    const second = await rotate(first);

    const late = { first, second }[presented];

    const [rotation, ending] = await raceBehindRowLock(second, () => refresh(second), () => end(late));

    expect(rotation?.status).toBe(200);
    expect(ending?.status).toBe(endStatus);
    expect(await liveTokens(user.id)).toEqual([]);
  });
});

describe("access tokens follow their session", () => {
  const account = (accessToken: string) =>
    request(app).get("/auth/github/account").set("Authorization", `Bearer ${accessToken}`);

  const signed = (claims: object) => jwt.sign(claims, process.env.JWT_SECRET!);

  it.each([
    ["a refresh token is reused", async (refreshToken: string) => {
      const rotated = (await refresh(refreshToken)).body.data;
      expect((await refresh(refreshToken)).status).toBe(401);
      return [rotated.accessToken as string];
    }],
    ["the user logs out", async (refreshToken: string) => {
      expect((await logout(refreshToken)).status).toBe(200);
      return [];
    }],
  ])("refuses access tokens as soon as %s, but not those of another session", async (_label, endSession) => {
    const user = await createUser();
    const ended = await issueUserSession(user);
    const other = await issueUserSession(user);
    expect((await account(ended.accessToken)).status).toBe(200);

    const later = await endSession(ended.refreshToken);

    for (const accessToken of [ended.accessToken, ...later]) {
      const response = await account(accessToken);
      expect(response.status).toBe(401);
      expect(response.body.message).toBe("Invalid or expired token");
    }
    expect((await account(other.accessToken)).status).toBe(200);
  });

  it("keeps the old and the new access token working after a rotation", async () => {
    const user = await createUser();
    const session = await issueUserSession(user);
    const rotated = (await refresh(session.refreshToken)).body.data;
    const [row] = await prisma.refresh_tokens.findMany({ where: { user_id: user.id }, take: 1 });

    for (const accessToken of [session.accessToken, rotated.accessToken as string]) {
      expect(jwt.decode(accessToken)).toMatchObject({ sub: user.id, sid: row!.family_id });
      expect((await account(accessToken)).status).toBe(200);
    }
  });

  it("accepts a token without a session id", async () => {
    const user = await createUser();

    expect((await account(issueAccessToken(user.id))).status).toBe(200);
  });

  it.each([
    ["a non-UUID string", "not-a-uuid"],
    ["a number", 5],
    ["null", null],
  ])("refuses a session id that is %s without looking it up", async (_label, sid) => {
    const user = await createUser();
    vi.mocked(hasLiveRefreshToken).mockClear();

    const response = await account(signed({ sub: user.id, sid }));

    expect(response.status).toBe(401);
    expect(response.body.message).toBe("Invalid or expired token");
    expect(hasLiveRefreshToken).not.toHaveBeenCalled();
  });

  it("answers a failed session lookup as a server error, not as a bad token", async () => {
    const user = await createUser();
    const session = await issueUserSession(user);
    vi.mocked(hasLiveRefreshToken).mockRejectedValueOnce(new Error("database unavailable"));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await account(session.accessToken);
    errorLog.mockRestore();

    expect(response.status).toBeGreaterThanOrEqual(500);
  });

  it("does not start a GitHub link with an access token of an ended session", async () => {
    const user = await createUser();
    const session = await issueUserSession(user);
    await logout(session.refreshToken);

    const response = await request(app)
      .post("/auth/github/start")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .send({ intent: "LINK" });

    expect(response.status).toBe(401);
    expect(response.body.message).toBe("Invalid or expired token");
  });
});
