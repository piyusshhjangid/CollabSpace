import { apiFetch } from "../lib/api";

export type CheckState = "passing" | "failing" | "pending";
export type PullRequestChecks =
  | { state: CheckState; checks: Array<{ name: string; state: CheckState; url: string | null }> }
  | { state: "unavailable"; reason: "NO_CHECKS" | "NO_PERMISSION" | "ERROR"; checks: [] };
export type PublicPullRequest = {
  number: number;
  title: string;
  htmlUrl: string;
  author: { login: string; avatarUrl: string | null } | null;
  isDraft: boolean;
  baseBranch: string;
  updatedAt: string;
  review: "APPROVED" | "CHANGES_REQUESTED" | "DISMISSED" | "COMMENTED" | "NONE" | "UNKNOWN";
  checks: PullRequestChecks;
};
/** `targetBranch` is where pull requests are expected to go, or null if the server could not find out. */
export type PublicPullRequestPage = { targetBranch: string | null; nextPage: number | null; pullRequests: PublicPullRequest[] };

export const getPublicPullRequests = (owner: string, name: string, page: number) =>
  apiFetch<PublicPullRequestPage>(`/api/github/public/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/pull-requests?page=${page}`);
