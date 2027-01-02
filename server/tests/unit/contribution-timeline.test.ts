import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  issue: vi.fn(),
  pulls: vi.fn(),
  github: vi.fn(),
}));
vi.mock("../../src/db/prisma.js", () => ({
  prisma: { github_issues: { findFirst: mocks.issue }, github_pull_requests: { findMany: mocks.pulls } },
}));
vi.mock("../../src/services/github-api.service.js", () => ({ githubJSON: mocks.github }));

import { getContributionTimeline, normalizeTimeline, timelineFromGithub } from "../../src/services/contribution-timeline.service.js";

const issue = { number: 7, repository_id: "repo", html_url: "https://github.com/a/b/issues/7", repositories: { owner_login: "a", name: "b" } };
const pull = { number: 9, linked_issues: [7], created_at: new Date("2026-01-02T00:00:00Z"), merged_at: new Date("2026-01-05T00:00:00Z"), html_url: "https://github.com/a/b/pull/9" };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.issue.mockResolvedValue(issue);
  mocks.pulls.mockResolvedValue([pull]);
  mocks.github.mockResolvedValue([]);
});

describe("contribution timeline", () => {
  it("orders by GitHub time and deduplicates by event identity", () => {
    const events = timelineFromGithub([
      { id: 2, event: "assigned", created_at: "2026-01-03T00:00:00Z" },
      { id: 1, event: "assigned", created_at: "2026-01-01T00:00:00Z" },
    ], issue.html_url, null);
    expect(normalizeTimeline([...events, events[0]!]).map((event) => event.id)).toEqual(["assigned:1", "assigned:2"]);
  });

  it("links reviews and checks to their source and excludes unrelated PRs", async () => {
    mocks.pulls.mockResolvedValue([pull, { ...pull, number: 10, linked_issues: [8] }]);
    mocks.github.mockImplementation(async (_user: string, path: string) => {
      if (path.includes("/issues/7/")) return [{ id: 1, event: "assigned", created_at: "2026-01-01T00:00:00Z" }];
      if (path.includes("/issues/9/")) return [
        { id: 2, event: "review_requested", created_at: "2026-01-03T00:00:00Z" },
        { id: 3, event: "reviewed", state: "changes_requested", submitted_at: "2026-01-04T00:00:00Z", html_url: "https://github.com/a/b/pull/9#review" },
      ];
      if (path.includes("/pulls/9")) return { head: { sha: "abc" } };
      if (path.includes("/check-runs")) return { total_count: 1, check_runs: [{ id: 4, name: "CI", status: "completed", completed_at: "2026-01-04T12:00:00Z", html_url: "https://github.com/a/b/checks/4" }] };
      throw new Error("Unexpected request");
    });
    const result = await getContributionTimeline("workspace", "user", "issue");
    expect(result.partial).toBe(false);
    expect(result.pullNumbers).toEqual([9]);
    expect(result.events.map((event) => event.kind)).toEqual(["assigned", "pr_opened", "review_requested", "changes_requested", "checks_completed", "merged"]);
    expect(result.events[3]?.url).toContain("#review");
    expect(mocks.pulls).toHaveBeenCalledWith(expect.objectContaining({ where: { repository_id: "repo" } }));
  });

  it("keeps known events and marks history partial when GitHub is unavailable", async () => {
    mocks.github.mockRejectedValue(new Error("Unavailable"));
    const result = await getContributionTimeline("workspace", "user", "issue");
    expect(result.partial).toBe(true);
    expect(result.events.map((event) => event.kind)).toEqual(["pr_opened", "merged"]);
  });

  it("stops before fetching external data when the issue is unavailable", async () => {
    mocks.issue.mockResolvedValue(null);
    await expect(getContributionTimeline("workspace", "user", "issue")).rejects.toThrow();
    expect(mocks.github).not.toHaveBeenCalled();
  });
});
