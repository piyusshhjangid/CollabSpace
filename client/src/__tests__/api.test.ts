import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { apiFetch, ApiError } from "../lib/api";
import {
  clearSession,
  setAccessToken,
  setRefreshToken,
  getAccessToken,
  getRefreshToken,
  getStoredUser,
  onSessionExpired,
  setSession,
} from "../lib/authSession";

describe("apiFetch client and interceptor", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    clearSession();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("attaches Authorization header when accessToken exists", async () => {
    setAccessToken("my-access-token");

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({ success: true, data: { value: 42 } }),
    });

    const res = await apiFetch<{ success: boolean; data: { value: number } }>("/api/test");

    expect(res.data.value).toBe(42);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "http://localhost:5000/api/test",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer my-access-token",
        }),
      }),
    );
  });

  it("handles 400 validation error cleanly with server message", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({ message: "GitHub authorization is unavailable" }),
    });

    await expect(apiFetch("/auth/github/start")).rejects.toThrowError(ApiError);
    await expect(apiFetch("/auth/github/start")).rejects.toMatchObject({
      status: 400,
      message: "GitHub authorization is unavailable",
    });
  });

  it("sanitizes 500 internal server error without displaying raw server details", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({ message: "Database connection failed at pgPool.connect line 42" }),
    });

    await expect(apiFetch("/api/projects")).rejects.toMatchObject({
      status: 500,
      message: "An unexpected server error occurred. Please try again later.",
    });
  });

  it("automatically refreshes access token and retries on 401 when refresh token is available", async () => {
    setAccessToken("expired-token");
    setRefreshToken("valid-refresh-token");

    let attempt = 0;
    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("/auth/refresh")) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ "content-type": "application/json" }),
          json: async () => ({
            success: true,
            data: {
              accessToken: "brand-new-token",
              refreshToken: "rotated-refresh-token",
            },
          }),
        };
      }

      attempt++;
      if (attempt === 1) {
        return {
          ok: false,
          status: 401,
          headers: new Headers({ "content-type": "application/json" }),
          json: async () => ({ message: "Invalid or expired token" }),
        };
      }

      return {
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => ({ success: true, data: "secured data" }),
      };
    });

    const result = await apiFetch<{ data: string }>("/api/workspaces");

    expect(result.data).toBe("secured data");
    expect(getAccessToken()).toBe("brand-new-token");
    expect(attempt).toBe(2);
  });

  it("prevents infinite loops when retried request also returns 401", async () => {
    setAccessToken("bad-token");
    setRefreshToken("fake-refresh");

    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("/auth/refresh")) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ "content-type": "application/json" }),
          json: async () => ({
            success: true,
            data: { accessToken: "new-token", refreshToken: "new-refresh" },
          }),
        };
      }
      return {
        ok: false,
        status: 401,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => ({ message: "Invalid or expired token" }),
      };
    });

    await expect(apiFetch("/api/workspaces")).rejects.toThrowError(ApiError);
  });

  it("dispatches collabspace:forbidden on HTTP 403", async () => {
    const dispatchSpy = vi.spyOn(window, "dispatchEvent");

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({ message: "Missing permission" }),
    });

    await expect(apiFetch("/api/projects")).rejects.toThrow();
    expect(dispatchSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "collabspace:forbidden",
      }),
    );
  });
});

describe("apiFetch when the session cannot be refreshed", () => {
  const originalFetch = globalThis.fetch;
  const user = { id: "u-1", name: "Alice", email: "alice@collabspace.dev" };
  const expired = vi.fn();
  let unsubscribe: () => void;

  const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => ({
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ "content-type": "application/json", ...headers }),
    json: async () => body,
  });
  const tokens = (accessToken: unknown, refreshToken: unknown) =>
    reply(200, { success: true, data: { accessToken, refreshToken } });
  const newTokens = () => tokens("new-access", "new-refresh");

  // Every other endpoint accepts only the new access token.
  function serve(refreshReply: () => unknown) {
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith("/auth/refresh")) return refreshReply();
      const { Authorization } = init.headers as Record<string, string>;
      return Authorization === "Bearer new-access"
        ? reply(200, { success: true })
        : reply(401, { message: "Invalid or expired token" });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    return () => ({
      refreshes: fetchMock.mock.calls.filter(([url]) => url.endsWith("/auth/refresh")).length,
      others: fetchMock.mock.calls.filter(([url]) => !url.endsWith("/auth/refresh")).length,
    });
  }

  const expectSessionKept = () => {
    expect(getAccessToken()).toBe("old-access");
    expect(getRefreshToken()).toBe("old-refresh");
    expect(getStoredUser()).toEqual(user);
    expect(expired).not.toHaveBeenCalled();
  };

  beforeEach(() => {
    localStorage.clear();
    clearSession();
    vi.restoreAllMocks();
    expired.mockClear();
    unsubscribe = onSessionExpired(expired);
    setSession({ accessToken: "old-access", refreshToken: "old-refresh", user });
  });

  afterEach(() => {
    unsubscribe();
    globalThis.fetch = originalFetch;
  });

  it.each<[string, () => unknown, number]>([
    ["a 500", () => reply(500, { message: "Internal Server Error" }), 500],
    ["a 503", () => reply(503, {}), 503],
    ["a 429", () => reply(429, {}), 429],
    ["another status", () => reply(404, {}), 404],
    ["a network failure", () => { throw new TypeError("Failed to fetch"); }, 0],
    ["a body that is not JSON", () => reply(200, "<html>", { "content-type": "text/html" }), 503],
    ["broken JSON", () => ({ ...newTokens(), json: async () => { throw new SyntaxError("bad"); } }), 503],
    ["a reply without data", () => reply(200, { success: true }), 503],
    ["no access token", () => tokens(undefined, "new-refresh"), 503],
    ["an empty refresh token", () => tokens("new-access", ""), 503],
    ["a token that is not a string", () => tokens(5, "new-refresh"), 503],
  ])("keeps the session after %s", async (_case, refreshReply, status) => {
    const calls = serve(refreshReply);

    const error = await apiFetch("/api/workspaces").catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status });
    expect(calls()).toEqual({ refreshes: 1, others: 1 });
    expectSessionKept();
  });

  it("passes on how long to wait after a 429", async () => {
    serve(() => reply(429, {}, { "Retry-After": "2" }));

    await expect(apiFetch("/api/workspaces")).rejects.toMatchObject({ status: 429, retryAfterMs: 2000 });
  });

  it.each([400, 401])("signs out when the refresh is answered with %i", async (status) => {
    const calls = serve(() => reply(status, { message: "Invalid refresh token" }));

    await expect(apiFetch("/api/workspaces")).rejects.toMatchObject({ status: 401, message: "Invalid or expired token" });

    expect(calls()).toEqual({ refreshes: 1, others: 1 });
    expect(expired).toHaveBeenCalledTimes(1);
    expect(getAccessToken()).toBeNull();
    expect(getRefreshToken()).toBeNull();
    expect(getStoredUser()).toBeNull();
  });

  it("refreshes again on the next request and succeeds", async () => {
    let attempt = 0;
    const calls = serve(() => (++attempt === 1 ? reply(503, {}) : newTokens()));
    await expect(apiFetch("/api/workspaces")).rejects.toMatchObject({ status: 503 });

    await expect(apiFetch("/api/workspaces")).resolves.toEqual({ success: true });

    expect(calls().refreshes).toBe(2);
    expect(getRefreshToken()).toBe("new-refresh");
    expect(expired).not.toHaveBeenCalled();
  });

  it("shares one failed refresh between simultaneous requests", async () => {
    const calls = serve(() => new Promise((resolve) => setTimeout(() => resolve(reply(503, {})), 10)));

    const results = await Promise.allSettled([1, 2, 3].map(() => apiFetch("/api/workspaces")));

    expect(results).toEqual(Array(3).fill({ status: "rejected", reason: expect.objectContaining({ status: 503 }) }));
    expect(calls()).toEqual({ refreshes: 1, others: 3 });
    expectSessionKept();
  });
});
