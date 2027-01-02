import { prisma } from "../db/prisma.js";
import { notFound } from "../lib/AppError.js";
import { githubJSON } from "./github-api.service.js";

type Kind = "assigned" | "pr_opened" | "review_requested" | "changes_requested" | "review" | "checks_completed" | "merged";
export type TimelineEvent = { id: string; kind: Kind; at: string; url: string; label: string; pullNumber: number | null };
type RawEvent = { id?: number; event?: string; state?: string; created_at?: string; submitted_at?: string; html_url?: string; actor?: { login?: string }; requested_reviewer?: { login?: string } };
type Check = { id: number; name: string; status: string; completed_at: string | null; html_url: string | null };

export function normalizeTimeline(events: TimelineEvent[]) {
  const unique = new Map<string, TimelineEvent>();
  for (const event of events) {
    if (!event.url || !Number.isFinite(Date.parse(event.at))) continue;
    if (!unique.has(event.id)) unique.set(event.id, event);
  }
  return [...unique.values()].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
}

export function timelineFromGithub(rows: RawEvent[], sourceUrl: string, pullNumber: number | null): TimelineEvent[] {
  return rows.flatMap((row) => {
    const kind: Kind | undefined = row.event === "assigned" && pullNumber === null ? "assigned"
      : row.event === "review_requested" && pullNumber !== null ? "review_requested"
      : row.event === "reviewed" && pullNumber !== null ? (row.state?.toLowerCase() === "changes_requested" ? "changes_requested" : "review")
      : undefined;
    const at = row.submitted_at ?? row.created_at;
    if (!kind || !row.id || !at) return [];
    return [{ id: `${kind}:${row.id}`, kind, at, url: row.html_url || `${sourceUrl}#event-${row.id}`, label: kind.replaceAll("_", " "), pullNumber }];
  });
}

export async function getContributionTimeline(workspaceId: string, userId: string, issueId: string) {
  const issue = await prisma.github_issues.findFirst({
    where: { id: issueId, repositories: { workspace_id: workspaceId, members: { some: { user_id: userId } } } },
    include: { repositories: { select: { id: true, owner_login: true, name: true } } },
  });
  if (!issue) throw notFound("Task not found.");
  const pulls = await prisma.github_pull_requests.findMany({
    where: { repository_id: issue.repository_id },
    select: { number: true, linked_issues: true, created_at: true, merged_at: true, html_url: true },
  });
  const linked = pulls.filter((pull) => Array.isArray(pull.linked_issues) && pull.linked_issues.some((n) => Number(n) === issue.number));
  const events: TimelineEvent[] = [];
  let partial = false;
  const base = `/repos/${encodeURIComponent(issue.repositories.owner_login)}/${encodeURIComponent(issue.repositories.name)}`;
  async function loadTimeline(number: number, url: string, pullNumber: number | null) {
    try {
      for (let page = 1; page <= 3; page++) {
        const rows = await githubJSON<RawEvent[]>(userId, `${base}/issues/${number}/timeline?per_page=100&page=${page}`);
        events.push(...timelineFromGithub(rows, url, pullNumber));
        if (rows.length < 100) return;
        if (page === 3) partial = true;
      }
    } catch { partial = true; }
  }
  await loadTimeline(issue.number, issue.html_url, null);
  for (const pull of linked) {
    events.push({ id: `pr_opened:${pull.number}`, kind: "pr_opened", at: pull.created_at.toISOString(), url: pull.html_url, label: "Pull request opened", pullNumber: pull.number });
    if (pull.merged_at) events.push({ id: `merged:${pull.number}`, kind: "merged", at: pull.merged_at.toISOString(), url: pull.html_url, label: "Pull request merged", pullNumber: pull.number });
    await loadTimeline(pull.number, pull.html_url, pull.number);
    try {
      const details = await githubJSON<{ head: { sha: string } }>(userId, `${base}/pulls/${pull.number}`);
      if (!details.head?.sha) { partial = true; continue; }
      const checks = await githubJSON<{ total_count: number; check_runs: Check[] }>(userId, `${base}/commits/${encodeURIComponent(details.head.sha)}/check-runs?per_page=100`);
      if (checks.total_count > checks.check_runs.length) partial = true;
      for (const check of checks.check_runs) {
        if (check.status === "completed" && check.completed_at && check.html_url) {
          events.push({ id: `check:${check.id}`, kind: "checks_completed", at: check.completed_at, url: check.html_url, label: `Check completed: ${check.name}`, pullNumber: pull.number });
        }
      }
    } catch { partial = true; }
  }
  return { events: normalizeTimeline(events), partial, pullNumbers: linked.map((pull) => pull.number) };
}
