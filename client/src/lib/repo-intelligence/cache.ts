import { INTELLIGENCE_VERSION, type IntelligenceOutputId } from "./types";

const PREFIX = "gitcollab:ri:";

export type CacheScope = "public" | "private";

function buildKey(
  repository: string,
  commitSha: string,
  output: IntelligenceOutputId,
  variant = "default",
  scope: CacheScope = "public",
): string {
  return `${PREFIX}${INTELLIGENCE_VERSION}:${scope}:${repository.toLowerCase()}:${commitSha}:${output}:${variant}`;
}

export function isCacheCommitMatch(cachedCommitSha: string | null | undefined, currentCommitSha: string): boolean {
  return Boolean(cachedCommitSha && currentCommitSha && cachedCommitSha === currentCommitSha);
}

export function readIntelligenceCache<T extends { commitSha?: string }>(
  repository: string,
  commitSha: string,
  output: IntelligenceOutputId,
  variant = "default",
  scope: CacheScope = "public",
): T | null {
  try {
    if (!commitSha) return null;
    const raw = window.localStorage.getItem(buildKey(repository, commitSha, output, variant, scope));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T;
    if (parsed && typeof parsed === "object" && "commitSha" in parsed && !isCacheCommitMatch(parsed.commitSha, commitSha)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeIntelligenceCache<T>(
  repository: string,
  commitSha: string,
  output: IntelligenceOutputId,
  value: T,
  variant = "default",
  scope: CacheScope = "public",
): void {
  try {
    if (!commitSha) return;
    window.localStorage.setItem(buildKey(repository, commitSha, output, variant, scope), JSON.stringify(value));
  } catch {
    // Ignore storage quota or private-browsing errors cleanly.
  }
}

export function clearIntelligenceCache(
  repository: string,
  commitSha: string,
  output: IntelligenceOutputId,
  variant = "default",
  scope: CacheScope = "public",
): void {
  try {
    if (!commitSha) return;
    window.localStorage.removeItem(buildKey(repository, commitSha, output, variant, scope));
  } catch {
    // Ignore storage errors.
  }
}
