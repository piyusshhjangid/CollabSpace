import type { PublicPullRequest, PullRequestChecks } from "../api/publicPullRequests";

export type Tone = "good" | "bad" | "open" | "neutral";
export type Label = { text: string; tone: Tone; hint?: string };

const UNAVAILABLE: Record<Extract<PullRequestChecks, { state: "unavailable" }>["reason"], Label> = {
  NO_CHECKS: { text: "No checks", tone: "neutral", hint: "GitHub has no checks for this pull request." },
  NO_PERMISSION: { text: "Checks not visible", tone: "neutral", hint: "GitCollab can’t read the checks and reviews of this pull request." },
  ERROR: { text: "Checks unavailable", tone: "neutral", hint: "GitHub didn’t answer. Try again in a moment." },
};

export function checksLabel(checks: PullRequestChecks): Label {
  if (checks.state === "unavailable") return UNAVAILABLE[checks.reason];
  if (checks.state === "passing") return { text: "Checks passing", tone: "good" };
  const count = checks.checks.filter((check) => check.state === checks.state).length;
  const verb = checks.state === "failing" ? "failing" : "running";
  // There is no count if GitHub knows more checks than it has listed.
  const text = count ? `${count} of ${checks.checks.length} ${checks.checks.length === 1 ? "check" : "checks"} ${verb}` : `Checks ${verb}`;
  return { text, tone: checks.state === "failing" ? "bad" : "open" };
}

export function reviewLabel(review: PublicPullRequest["review"]): Label {
  switch (review) {
    case "APPROVED":
      return { text: "Approved", tone: "good" };
    case "CHANGES_REQUESTED":
      return { text: "Changes requested", tone: "bad" };
    case "COMMENTED":
      return { text: "Reviewed, not approved", tone: "open" };
    case "DISMISSED":
      return { text: "Review dismissed", tone: "open" };
    case "UNKNOWN":
      return { text: "Reviews not visible", tone: "neutral" };
    default:
      return { text: "No review yet", tone: "open" };
  }
}

/** `target` is null if nobody could say where pull requests should go. Then the branch is only named. */
export function branchLabel(base: string, target: string | null): Label {
  return target && base !== target ? { text: `Into ${base}, not ${target}`, tone: "open" } : { text: `Into ${base}`, tone: "neutral" };
}

/** One line for an open pull request: ready, or everything that is missing. */
export function readiness(pull: Pick<PublicPullRequest, "isDraft" | "baseBranch" | "review" | "checks">, target: string | null): Label {
  const { checks, review } = pull;
  const missing: string[] = [];
  if (pull.isDraft) missing.push("still a draft");
  if (checks.state === "failing") missing.push("checks are failing");
  if (checks.state === "pending") missing.push("checks are running");
  // Not knowing the checks is not the same as having none.
  if (checks.state === "unavailable" && checks.reason !== "NO_CHECKS") missing.push("checks are unknown");
  if (review === "UNKNOWN") missing.push("reviews are unknown");
  else if (review === "CHANGES_REQUESTED") missing.push("changes were requested");
  else if (review !== "APPROVED") missing.push("needs an approval");
  if (target && pull.baseBranch !== target) missing.push(`not into ${target}`);
  return missing.length ? { text: `Not ready: ${missing.join(", ")}`, tone: "open" } : { text: "Ready to merge", tone: "good" };
}
