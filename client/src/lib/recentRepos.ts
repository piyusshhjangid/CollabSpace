export type RecentRepo = {
  owner: string;
  repo: string;
  exploredAt: number;
};

const STORAGE_KEY = "collabspace-recent-repos";
const MAX_RECENT_REPOS = 6;

function isRecentRepo(value: unknown): value is RecentRepo {
  if (!value || typeof value !== "object") return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.owner === "string" &&
    entry.owner.length > 0 &&
    typeof entry.repo === "string" &&
    entry.repo.length > 0 &&
    typeof entry.exploredAt === "number" &&
    Number.isFinite(entry.exploredAt)
  );
}

export function loadRecentRepos(): RecentRepo[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isRecentRepo).slice(0, MAX_RECENT_REPOS);
  } catch {
    return [];
  }
}

export function recordRecentRepo(owner: string, repo: string): RecentRepo[] {
  const entry: RecentRepo = { owner, repo, exploredAt: Date.now() };
  const next = [
    entry,
    ...loadRecentRepos().filter(
      (item) =>
        item.owner.toLowerCase() !== owner.toLowerCase() ||
        item.repo.toLowerCase() !== repo.toLowerCase(),
    ),
  ].slice(0, MAX_RECENT_REPOS);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable (private mode / quota) — history is best-effort.
  }
  return next;
}

export function clearRecentRepos(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore — nothing else to do if storage is unavailable.
  }
}
