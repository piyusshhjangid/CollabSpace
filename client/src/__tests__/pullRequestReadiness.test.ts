import { describe, expect, it } from "vitest";
import type { CheckState, PublicPullRequest, PullRequestChecks } from "../api/publicPullRequests";
import { branchLabel, checksLabel, readiness, reviewLabel } from "../lib/pullRequestReadiness";

const checks = (state: CheckState, ...states: CheckState[]): PullRequestChecks => ({
  state,
  checks: states.map((value, index) => ({ name: `check ${index}`, state: value, url: null })),
});
const unavailable = (reason: "NO_CHECKS" | "NO_PERMISSION" | "ERROR"): PullRequestChecks => ({ state: "unavailable", reason, checks: [] });
const pull = { isDraft: false, baseBranch: "develop", review: "APPROVED", checks: checks("passing", "passing") } as const;

describe("checksLabel", () => {
  it.each([
    [checks("passing", "passing", "passing"), "Checks passing", "good"],
    [checks("failing", "failing", "failing", "passing"), "2 of 3 checks failing", "bad"],
    [checks("failing", "failing"), "1 of 1 check failing", "bad"],
    [checks("failing", "passing"), "Checks failing", "bad"],
    [checks("pending", "pending", "passing"), "1 of 2 checks running", "open"],
    [unavailable("NO_CHECKS"), "No checks", "neutral"],
    [unavailable("NO_PERMISSION"), "Checks not visible", "neutral"],
    [unavailable("ERROR"), "Checks unavailable", "neutral"],
  ])("%j", (input, text, tone) => {
    expect(checksLabel(input)).toMatchObject({ text, tone });
  });
});

describe("readiness", () => {
  it("is ready with green checks, an approval and the right branch", () => {
    expect(readiness(pull, "develop")).toEqual({ text: "Ready to merge", tone: "good" });
    expect(readiness({ ...pull, checks: unavailable("NO_CHECKS") }, "develop").text).toBe("Ready to merge");
  });

  it.each<[Partial<PublicPullRequest>, string]>([
    [{ review: "NONE" }, "needs an approval"],
    [{ review: "COMMENTED" }, "needs an approval"],
    [{ review: "DISMISSED" }, "needs an approval"],
    [{ review: "CHANGES_REQUESTED", checks: checks("pending", "pending") }, "checks are running, changes were requested"],
    [{ isDraft: true, baseBranch: "main", review: "NONE", checks: checks("failing", "failing") }, "still a draft, checks are failing, needs an approval, not into develop"],
    // Not knowing something never makes a pull request ready.
    [{ checks: unavailable("ERROR") }, "checks are unknown"],
    [{ review: "UNKNOWN" }, "reviews are unknown"],
    [{ review: "UNKNOWN", checks: unavailable("NO_PERMISSION") }, "checks are unknown, reviews are unknown"],
  ])("names everything that is missing: %j", (change, missing) => {
    expect(readiness({ ...pull, ...change }, "develop")).toEqual({ text: `Not ready: ${missing}`, tone: "open" });
  });

  it("only says something about the branch when the expected one is known", () => {
    const intoMain = { ...pull, baseBranch: "main" };
    expect(readiness(intoMain, "develop").text).toBe("Not ready: not into develop");
    expect(readiness(intoMain, "main").text).toBe("Ready to merge");
    expect(readiness(intoMain, null).text).toBe("Ready to merge");
  });
});

it("labels the review", () => {
  expect((["APPROVED", "CHANGES_REQUESTED", "COMMENTED", "DISMISSED", "NONE", "UNKNOWN"] as const).map((review) => reviewLabel(review).text)).toEqual([
    "Approved", "Changes requested", "Reviewed, not approved", "Review dismissed", "No review yet", "Reviews not visible",
  ]);
});

it("marks a branch only if another one is expected", () => {
  expect(branchLabel("develop", "develop")).toEqual({ text: "Into develop", tone: "neutral" });
  expect(branchLabel("main", "develop")).toEqual({ text: "Into main, not develop", tone: "open" });
  expect(branchLabel("main", null)).toEqual({ text: "Into main", tone: "neutral" });
});
