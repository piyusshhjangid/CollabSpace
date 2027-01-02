import { describe, expect, it, vi } from "vitest";
import {
  GITHUB_STARS_API_URL,
  GITHUB_STARS_CACHE_KEY,
  GITHUB_STARS_CACHE_TTL_MS,
  GITHUB_STARS_RATE_LIMIT_BACKOFF_MS,
  loadGitHubStarCount,
  readStarCache,
  writeStarBackoff,
  writeStarCache,
} from "../lib/githubStars";

function createStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => [...store.keys()][index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("GitHub star count cache", () => {
  it("reuses a cached count within the TTL without calling the network", async () => {
    const storage = createStorage();
    const now = () => 1_000_000;
    const fetcher = vi.fn(async () => jsonResponse({ stargazers_count: 42 }));

    writeStarCache(42, storage, now());
    const result = await loadGitHubStarCount({ storage, now, fetcher });

    expect(result).toEqual({ status: "cached", count: 42 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("fetches and caches the count when the cache is empty or expired", async () => {
    const storage = createStorage();
    let current = 5_000_000;
    const now = () => current;
    const fetcher = vi.fn(async () => jsonResponse({ stargazers_count: 128 }));

    expect(await loadGitHubStarCount({ storage, now, fetcher })).toEqual({
      status: "fetched",
      count: 128,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(
      GITHUB_STARS_API_URL,
      expect.objectContaining({ headers: { Accept: "application/vnd.github+json" } }),
    );

    current += GITHUB_STARS_CACHE_TTL_MS - 1;
    expect(readStarCache(storage, now())).toEqual({ status: "hit", count: 128 });
    expect(await loadGitHubStarCount({ storage, now, fetcher })).toEqual({
      status: "cached",
      count: 128,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);

    current += 1;
    expect(readStarCache(storage, now())).toEqual({ status: "miss" });
    expect(await loadGitHubStarCount({ storage, now, fetcher })).toEqual({
      status: "fetched",
      count: 128,
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("treats missing, malformed, and corrupted entries as cache misses", () => {
    const storage = createStorage();
    expect(readStarCache(storage, 100)).toEqual({ status: "miss" });

    const invalidEntries = [
      "{not-json",
      "null",
      "42",
      '"text"',
      "[]",
      JSON.stringify({ count: 5 }),
      JSON.stringify({ count: 5, expiresAt: "soon" }),
      JSON.stringify({ count: "many", expiresAt: 999 }),
      JSON.stringify({ count: -1, expiresAt: 999 }),
      JSON.stringify({ count: 1.5, expiresAt: 999 }),
    ];
    for (const raw of invalidEntries) {
      storage.setItem(GITHUB_STARS_CACHE_KEY, raw);
      expect(readStarCache(storage, 100)).toEqual({ status: "miss" });
    }
  });

  it("recovers from corrupted storage by fetching a fresh count", async () => {
    const storage = createStorage();
    storage.setItem(GITHUB_STARS_CACHE_KEY, "{corrupted");
    const fetcher = vi.fn(async () => jsonResponse({ stargazers_count: 7 }));

    expect(await loadGitHubStarCount({ storage, now: () => 100, fetcher })).toEqual({
      status: "fetched",
      count: 7,
    });
    expect(readStarCache(storage, 100)).toEqual({ status: "hit", count: 7 });
  });

  it("does not throw when storage access fails", async () => {
    const storage = {
      get length() {
        throw new Error("storage disabled");
      },
      clear: () => {
        throw new Error("storage disabled");
      },
      getItem: () => {
        throw new Error("storage disabled");
      },
      key: () => {
        throw new Error("storage disabled");
      },
      removeItem: () => {
        throw new Error("storage disabled");
      },
      setItem: () => {
        throw new Error("storage disabled");
      },
    } as unknown as Storage;
    const fetcher = vi.fn(async () => jsonResponse({ stargazers_count: 7 }));

    expect(readStarCache(storage, 100)).toEqual({ status: "miss" });
    expect(await loadGitHubStarCount({ storage, now: () => 100, fetcher })).toEqual({
      status: "fetched",
      count: 7,
    });
  });

  it("works without storage available", async () => {
    const fetcher = vi.fn(async () => jsonResponse({ stargazers_count: 3 }));

    expect(readStarCache(null, 100)).toEqual({ status: "miss" });
    expect(await loadGitHubStarCount({ storage: null, now: () => 100, fetcher })).toEqual({
      status: "fetched",
      count: 3,
    });
  });

  it("backs off after 403/429 responses instead of retrying on every call", async () => {
    for (const status of [403, 429]) {
      const storage = createStorage();
      let current = 10_000;
      const now = () => current;
      const fetcher = vi.fn(async () => jsonResponse({ message: "rate limit" }, status));

      expect(await loadGitHubStarCount({ storage, now, fetcher })).toEqual({
        status: "unavailable",
      });
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(readStarCache(storage, now())).toEqual({ status: "backoff" });

      expect(await loadGitHubStarCount({ storage, now, fetcher })).toEqual({
        status: "unavailable",
      });
      expect(fetcher).toHaveBeenCalledTimes(1);

      current += GITHUB_STARS_RATE_LIMIT_BACKOFF_MS - 1;
      expect(await loadGitHubStarCount({ storage, now, fetcher })).toEqual({
        status: "unavailable",
      });
      expect(fetcher).toHaveBeenCalledTimes(1);

      current += 1;
      const recovered = vi.fn(async () => jsonResponse({ stargazers_count: 9 }));
      expect(await loadGitHubStarCount({ storage, now, fetcher: recovered })).toEqual({
        status: "fetched",
        count: 9,
      });
      expect(recovered).toHaveBeenCalledTimes(1);
    }
  });

  it("returns unavailable without throwing when the request fails or the payload is invalid", async () => {
    const failing = vi.fn(async () => {
      throw new Error("network down");
    });
    expect(
      await loadGitHubStarCount({ storage: createStorage(), now: () => 100, fetcher: failing }),
    ).toEqual({ status: "unavailable" });

    const serverError = vi.fn(async () => jsonResponse({ message: "boom" }, 500));
    expect(
      await loadGitHubStarCount({ storage: createStorage(), now: () => 100, fetcher: serverError }),
    ).toEqual({ status: "unavailable" });

    for (const payload of [{}, { stargazers_count: "42" }, { stargazers_count: -1 }, { stargazers_count: null }]) {
      const invalid = vi.fn(async () => jsonResponse(payload));
      const storage = createStorage();
      expect(await loadGitHubStarCount({ storage, now: () => 100, fetcher: invalid })).toEqual({
        status: "unavailable",
      });
      expect(readStarCache(storage, 100)).toEqual({ status: "miss" });
    }
  });

  it("uses sessionStorage by default", () => {
    sessionStorage.clear();
    writeStarCache(11, undefined, 1_000);
    expect(readStarCache(undefined, 1_000 + 10)).toEqual({ status: "hit", count: 11 });
    sessionStorage.clear();
    writeStarBackoff(undefined, 1_000);
    expect(readStarCache(undefined, 1_000 + 10)).toEqual({ status: "backoff" });
    sessionStorage.clear();
  });
});
