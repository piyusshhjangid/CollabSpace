export const GITHUB_STARS_API_URL = "https://api.github.com/repos/piyusshhjangid/CollabSpace";
export const GITHUB_STARS_CACHE_KEY = "gitcollab:github-stars";
export const GITHUB_STARS_CACHE_TTL_MS = 15 * 60 * 1000;
export const GITHUB_STARS_RATE_LIMIT_BACKOFF_MS = 5 * 60 * 1000;

type StarCacheEntry = { count: number | null; expiresAt: number };

export type StarCacheLookup =
  | { status: "hit"; count: number }
  | { status: "backoff" }
  | { status: "miss" };

export type GitHubStarCountResult =
  | { status: "cached"; count: number }
  | { status: "fetched"; count: number }
  | { status: "unavailable" };

function defaultStorage(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

export function readStarCache(
  storage: Storage | null = defaultStorage(),
  now: number = Date.now(),
): StarCacheLookup {
  if (!storage) return { status: "miss" };
  try {
    const raw = storage.getItem(GITHUB_STARS_CACHE_KEY);
    if (!raw) return { status: "miss" };
    const entry = JSON.parse(raw) as Partial<StarCacheEntry> | null;
    if (!entry || typeof entry !== "object") return { status: "miss" };
    if (
      typeof entry.expiresAt !== "number" ||
      !Number.isFinite(entry.expiresAt) ||
      entry.expiresAt <= now
    ) {
      return { status: "miss" };
    }
    if (entry.count === null) return { status: "backoff" };
    if (
      typeof entry.count !== "number" ||
      !Number.isInteger(entry.count) ||
      entry.count < 0
    ) {
      return { status: "miss" };
    }
    return { status: "hit", count: entry.count };
  } catch {
    return { status: "miss" };
  }
}

function writeStarCacheEntry(storage: Storage | null, entry: StarCacheEntry): void {
  if (!storage) return;
  try {
    storage.setItem(GITHUB_STARS_CACHE_KEY, JSON.stringify(entry));
  } catch {
    // Storage can be full or disabled; the star count simply stays uncached.
  }
}

export function writeStarCache(
  count: number,
  storage: Storage | null = defaultStorage(),
  now: number = Date.now(),
): void {
  writeStarCacheEntry(storage, { count, expiresAt: now + GITHUB_STARS_CACHE_TTL_MS });
}

export function writeStarBackoff(
  storage: Storage | null = defaultStorage(),
  now: number = Date.now(),
): void {
  writeStarCacheEntry(storage, {
    count: null,
    expiresAt: now + GITHUB_STARS_RATE_LIMIT_BACKOFF_MS,
  });
}

type LoadGitHubStarCountOptions = {
  storage?: Storage | null;
  now?: () => number;
  fetcher?: typeof fetch;
  signal?: AbortSignal;
};

export async function loadGitHubStarCount(
  options: LoadGitHubStarCountOptions = {},
): Promise<GitHubStarCountResult> {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const now = options.now ?? Date.now;
  const cached = readStarCache(storage, now());
  if (cached.status === "hit") return { status: "cached", count: cached.count };
  if (cached.status === "backoff") return { status: "unavailable" };

  try {
    const response = await (options.fetcher ?? fetch)(GITHUB_STARS_API_URL, {
      headers: { Accept: "application/vnd.github+json" },
      signal: options.signal,
    });
    if (response.status === 403 || response.status === 429) {
      writeStarBackoff(storage, now());
      return { status: "unavailable" };
    }
    if (!response.ok) return { status: "unavailable" };
    const repository = (await response.json()) as { stargazers_count?: unknown };
    const count = repository.stargazers_count;
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
      return { status: "unavailable" };
    }
    writeStarCache(count, storage, now());
    return { status: "fetched", count };
  } catch {
    return { status: "unavailable" };
  }
}
