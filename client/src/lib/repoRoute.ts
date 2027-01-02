export const RESERVED_APP_SEGMENTS = new Set([
  "architecture",
  "context",
  "issues",
  "profile",
  "repositories",
  "connect",
  "auth",
  "settings",
  "api",
  "tasks",
  "login",
  "signup",
  "onboarding",
  "pull-requests",
  "contributors",
  "activity",
  "codebase",
  "workspaces",
  "projects",
  "execution",
  "delivery-health",
  "insights",
]);

const SLUG_RE = /^[A-Za-z0-9_.-]{1,100}$/;

export function isValidGithubSegment(value: string | undefined): value is string {
  return Boolean(value && SLUG_RE.test(value) && value !== "." && value !== "..");
}

export function isReservedAppSegment(value: string | undefined): boolean {
  return Boolean(value && RESERVED_APP_SEGMENTS.has(value.toLowerCase()));
}

export function normalizeBranchName(value: string): string | null {
  const branch = value.trim();

  if (!branch || branch.length > 255) return null;

  const segments = branch.split("/");

  if (segments.some((segment) => !isValidGithubSegment(segment))) {
    return null;
  }

  if (
    branch.startsWith("/") ||
    branch.endsWith("/") ||
    branch.includes("..") ||
    branch.includes("@{") ||
    branch.endsWith(".") ||
    branch.includes("\\") ||
    branch.includes(" ") ||
    branch.includes("~") ||
    branch.includes("^") ||
    branch.includes(":") ||
    branch.includes("?") ||
    branch.includes("*") ||
    branch.includes("[")
  ) {
    return null;
  }

  return branch;
}

export function branchToAppPath(
  owner: string,
  repo: string,
  branch: string,
  defaultBranch?: string | null,
): string | null {
  const normalizedBranch = normalizeBranchName(branch);

  if (!normalizedBranch) return null;

  if (normalizedBranch === defaultBranch) {
    return `/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  }

  return `/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/tree/${encodeURIComponent(normalizedBranch)}`;
}

export type ParsedGithubTarget =
  | { kind: "repo"; owner: string; repo: string; branch?: string }
  | { kind: "issue"; owner: string; repo: string; issueNumber: number };

function parseGithubPath(parts: string[], allowRepositoryFallback = false): ParsedGithubTarget | null {
  const [owner, rawRepo, section, value] = parts;
  const repo = rawRepo?.replace(/\.git$/i, "");
  if (!isValidGithubSegment(owner) || isReservedAppSegment(owner) || !isValidGithubSegment(repo)) {
    return null;
  }

  if (section === "issues" && value) {
    const issueNumber = Number(value);
    if (Number.isSafeInteger(issueNumber) && issueNumber > 0) {
      return { kind: "issue", owner, repo, issueNumber };
    }
    return null;
  }

  if (section === "tree" && value) {
    try {
      // GitHub tree URLs may contain literal slashes while app paths encode the branch.
      const branch = decodeURIComponent(parts.slice(3).join("/"));
      return { kind: "repo", owner, repo, branch };
    } catch {
      return null;
    }
  }

  return parts.length === 2 || allowRepositoryFallback ? { kind: "repo", owner, repo } : null;
}

export function parseGithubInput(raw: string): ParsedGithubTarget | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Support owner/repo#123 shorthand.
  const hashIssue = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)#(\d+)$/);
  if (hashIssue) {
    const [, owner, repo, num] = hashIssue;
    return parseGithubPath([owner, repo, "issues", num]);
  }

  // Read only the pathname of pasted GitHub URLs, not query parameters or fragments.
  if (/^https?:\/\//i.test(trimmed) || /^(?:www\.)?github\.com\//i.test(trimmed)) {
    try {
      const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      const url = new URL(normalized);
      if (!/^(?:www\.)?github\.com$/i.test(url.hostname)) return null;
      return parseGithubPath(url.pathname.split("/").filter(Boolean), true);
    } catch {
      return null;
    }
  }

  // Support owner/repo and app issue/tree paths with or without a leading slash.
  return parseGithubPath(trimmed.replace(/^\/+|\/+$/g, "").split("/"));
}

export function targetToAppPath(target: ParsedGithubTarget): string {
  const owner = encodeURIComponent(target.owner);
  const repo = encodeURIComponent(target.repo);
  if (target.kind === "issue") {
    return `/${owner}/${repo}/issues/${target.issueNumber}`;
  }
  if (target.branch) {
    return `/${owner}/${repo}/tree/${encodeURIComponent(target.branch)}`;
  }
  return `/${owner}/${repo}`;
}
