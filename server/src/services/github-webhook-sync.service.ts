import { prisma } from "../db/prisma.js";
import { githubClosingIssueNumbers } from "../lib/github-links.js";

type Obj = Record<string, unknown>;
type RepositoryRecord = { id: string; workspace_id: string; github_id: bigint; full_name: string };

const obj = (value: unknown): Obj => value && typeof value === "object" && !Array.isArray(value) ? value as Obj : {};
const str = (value: unknown) => typeof value === "string" ? value : "";
const num = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : null;
const url = (value: unknown) => typeof value === "string" && /^https:\/\//i.test(value) ? value : null;
const date = (value: unknown, fallback: Date) => {
  const parsed = str(value);
  return parsed && Number.isFinite(Date.parse(parsed)) ? new Date(parsed) : fallback;
};
const jsonActors = (value: unknown) => Array.isArray(value) ? value.map(obj).map((actor) => ({
  id: num(actor.id), login: str(actor.login), avatarUrl: url(actor.avatar_url), profileUrl: url(actor.html_url), name: str(actor.name) || null,
})).filter((actor) => actor.login) : [];
const jsonLabels = (value: unknown) => Array.isArray(value) ? value.map(obj).map((label) => ({
  name: str(label.name), color: str(label.color) || null, description: str(label.description) || null,
})).filter((label) => label.name) : [];

async function contributorFrom(payload: unknown) {
  const person = obj(payload);
  const id = num(person.id);
  const login = str(person.login);
  const profileUrl = url(person.html_url) ?? (login ? `https://github.com/${encodeURIComponent(login)}` : null);
  if (!id || !login || !profileUrl) return null;
  const githubUserId = BigInt(id);
  const user = await prisma.users.findUnique({ where: { github_user_id: githubUserId }, select: { id: true } });
  return prisma.github_contributors.upsert({
    where: { github_user_id: githubUserId },
    create: {
      github_user_id: githubUserId,
      login,
      display_name: str(person.name) || null,
      avatar_url: url(person.avatar_url),
      profile_url: profileUrl,
      user_id: user?.id ?? null,
    },
    update: {
      login,
      display_name: str(person.name) || null,
      avatar_url: url(person.avatar_url),
      profile_url: profileUrl,
      ...(user ? { user_id: user.id } : {}),
      last_seen_at: new Date(),
    },
    select: { id: true, user_id: true, login: true, avatar_url: true, profile_url: true },
  });
}

async function notifyGithubUser(userId: string | null | undefined, actorUserId: string | null | undefined, type: string, title: string, body: string | null, href: string | null, metadata: Record<string, unknown>) {
  if (!userId || userId === actorUserId) return;
  await prisma.github_notifications.create({ data: { user_id: userId, type, title, body, href, metadata: metadata as never } });
}

async function notificationUserForContributor(contributorId: string | null | undefined) {
  if (!contributorId) return null;
  const contributor = await prisma.github_contributors.findUnique({ where: { id: contributorId }, select: { user_id: true } });
  return contributor?.user_id ?? null;
}

async function notificationUsersForLogins(logins: string[]) {
  if (!logins.length) return [];
  return prisma.users.findMany({ where: { github_username: { in: [...new Set(logins)] } }, select: { id: true } });
}

async function touchRepositoryContributor(repositoryId: string, contributorId: string, kind: "ISSUE" | "PR" | "REVIEW" | "ACTIVITY", occurredAt: Date) {
  const increment = kind === "ISSUE" ? { issues_opened: { increment: 1 }, contribution_count: { increment: 1 } }
    : kind === "PR" ? { prs_opened: { increment: 1 }, contribution_count: { increment: 1 } }
      : kind === "REVIEW" ? { reviews_submitted: { increment: 1 }, contribution_count: { increment: 1 } }
        : { contribution_count: { increment: 1 } };
  await prisma.github_repository_contributors.upsert({
    where: { repository_id_contributor_id: { repository_id: repositoryId, contributor_id: contributorId } },
    create: {
      repository_id: repositoryId,
      contributor_id: contributorId,
      contribution_count: 1,
      issues_opened: kind === "ISSUE" ? 1 : 0,
      prs_opened: kind === "PR" ? 1 : 0,
      prs_merged: 0,
      reviews_submitted: kind === "REVIEW" ? 1 : 0,
      last_contributed_at: occurredAt,
    },
    update: { ...increment, last_contributed_at: occurredAt },
  });
}

async function syncIssue(repository: RepositoryRecord, payload: Obj, occurredAt: Date) {
  const issue = obj(payload.issue);
  const githubId = num(issue.id);
  const number = num(issue.number);
  if (!githubId || !number) return null;
  const author = await contributorFrom(issue.user);
  const state = str(issue.state).toLowerCase() === "closed" ? "closed" : "open";
  const updatedAt = date(issue.updated_at, occurredAt);
  const existing = await prisma.github_issues.findUnique({
    where: { repository_id_github_id: { repository_id: repository.id, github_id: BigInt(githubId) } },
  });
  // GitHub does not guarantee delivery order. Never let an older webhook roll
  // an issue back to an earlier state; its activity can still be retained.
  if (existing && existing.updated_at > updatedAt) return { saved: existing, author };
  const saved = await prisma.github_issues.upsert({
    where: { repository_id_github_id: { repository_id: repository.id, github_id: BigInt(githubId) } },
    create: {
      repository_id: repository.id,
      github_id: BigInt(githubId),
      number,
      title: str(issue.title) || `Task #${number}`,
      body: str(issue.body) || null,
      author_contributor_id: author?.id ?? null,
      author_login: str(obj(issue.user).login) || null,
      author_avatar_url: url(obj(issue.user).avatar_url),
      author_profile_url: url(obj(issue.user).html_url),
      assignees: jsonActors(issue.assignees),
      labels: jsonLabels(issue.labels),
      milestone_title: str(obj(issue.milestone).title) || null,
      state,
      created_at: date(issue.created_at, occurredAt),
      updated_at: updatedAt,
      closed_at: state === "closed" ? date(issue.closed_at, occurredAt) : null,
      html_url: url(issue.html_url) ?? `https://github.com/${repository.full_name}/issues/${number}`,
    },
    update: {
      title: str(issue.title) || `Task #${number}`,
      body: str(issue.body) || null,
      author_contributor_id: author?.id ?? null,
      author_login: str(obj(issue.user).login) || null,
      author_avatar_url: url(obj(issue.user).avatar_url),
      author_profile_url: url(obj(issue.user).html_url),
      assignees: jsonActors(issue.assignees),
      labels: jsonLabels(issue.labels),
      milestone_title: str(obj(issue.milestone).title) || null,
      state,
      updated_at: updatedAt,
      closed_at: state === "closed" ? date(issue.closed_at, occurredAt) : null,
      html_url: url(issue.html_url) ?? `https://github.com/${repository.full_name}/issues/${number}`,
    },
  });
  return { saved, author };
}

async function syncPullRequest(repository: RepositoryRecord, payload: Obj, occurredAt: Date) {
  const pull = obj(payload.pull_request);
  const githubId = num(pull.id);
  const number = num(pull.number);
  if (!githubId || !number) return null;
  const author = await contributorFrom(pull.user);
  const isMerged = pull.merged === true;
  const state = str(pull.state).toLowerCase() === "closed" ? "closed" : "open";
  const isDraft = pull.draft === true;
  const mergeStatus = isMerged ? "MERGED" : state === "closed" ? "CLOSED" : isDraft ? "DRAFT" : "OPEN";
  const linkedIssues = githubClosingIssueNumbers(str(pull.title), str(pull.body) || null);
  const head = obj(pull.head);
  const base = obj(pull.base);
  const updatedAt = date(pull.updated_at, occurredAt);
  const existing = await prisma.github_pull_requests.findUnique({
    where: { repository_id_github_id: { repository_id: repository.id, github_id: BigInt(githubId) } },
  });
  // Preserve the newest known PR state when GitHub redelivers an older event.
  if (existing && existing.updated_at > updatedAt) return { saved: existing, author };
  const saved = await prisma.github_pull_requests.upsert({
    where: { repository_id_github_id: { repository_id: repository.id, github_id: BigInt(githubId) } },
    create: {
      repository_id: repository.id,
      github_id: BigInt(githubId),
      number,
      title: str(pull.title) || `Pull request #${number}`,
      body: str(pull.body) || null,
      author_contributor_id: author?.id ?? null,
      author_login: str(obj(pull.user).login) || null,
      author_avatar_url: url(obj(pull.user).avatar_url),
      author_profile_url: url(obj(pull.user).html_url),
      head_branch: str(head.ref) || "unknown",
      base_branch: str(base.ref) || "unknown",
      is_draft: isDraft,
      state,
      is_merged: isMerged,
      merge_status: mergeStatus,
      requested_reviewers: jsonActors(pull.requested_reviewers),
      linked_issues: linkedIssues,
      commits_count: num(pull.commits) ?? 0,
      additions: num(pull.additions) ?? 0,
      deletions: num(pull.deletions) ?? 0,
      created_at: date(pull.created_at, occurredAt),
      updated_at: updatedAt,
      merged_at: isMerged ? date(pull.merged_at, occurredAt) : null,
      closed_at: state === "closed" ? date(pull.closed_at, occurredAt) : null,
      html_url: url(pull.html_url) ?? `https://github.com/${repository.full_name}/pull/${number}`,
    },
    update: {
      title: str(pull.title) || `Pull request #${number}`,
      body: str(pull.body) || null,
      author_contributor_id: author?.id ?? null,
      author_login: str(obj(pull.user).login) || null,
      author_avatar_url: url(obj(pull.user).avatar_url),
      author_profile_url: url(obj(pull.user).html_url),
      head_branch: str(head.ref) || "unknown",
      base_branch: str(base.ref) || "unknown",
      is_draft: isDraft,
      state,
      is_merged: isMerged,
      merge_status: mergeStatus,
      requested_reviewers: jsonActors(pull.requested_reviewers),
      linked_issues: linkedIssues,
      commits_count: num(pull.commits) ?? 0,
      additions: num(pull.additions) ?? 0,
      deletions: num(pull.deletions) ?? 0,
      updated_at: updatedAt,
      merged_at: isMerged ? date(pull.merged_at, occurredAt) : null,
      closed_at: state === "closed" ? date(pull.closed_at, occurredAt) : null,
      html_url: url(pull.html_url) ?? `https://github.com/${repository.full_name}/pull/${number}`,
    },
  });
  return { saved, author };
}

async function syncReview(repository: RepositoryRecord, payload: Obj, occurredAt: Date) {
  const pull = await syncPullRequest(repository, payload, occurredAt);
  const review = obj(payload.review);
  const githubId = num(review.id);
  if (!pull || !githubId) return pull;
  const reviewer = await contributorFrom(review.user);
  await prisma.github_pull_request_reviews.upsert({
    where: { github_id: BigInt(githubId) },
    create: {
      pull_request_id: pull.saved.id,
      github_id: BigInt(githubId),
      reviewer_contributor_id: reviewer?.id ?? null,
      reviewer_login: str(obj(review.user).login) || null,
      reviewer_avatar_url: url(obj(review.user).avatar_url),
      state: str(review.state).toUpperCase() || "COMMENTED",
      body: str(review.body) || null,
      submitted_at: str(review.submitted_at) ? date(review.submitted_at, occurredAt) : null,
      html_url: url(review.html_url),
    },
    update: {
      reviewer_contributor_id: reviewer?.id ?? null,
      reviewer_login: str(obj(review.user).login) || null,
      reviewer_avatar_url: url(obj(review.user).avatar_url),
      state: str(review.state).toUpperCase() || "COMMENTED",
      body: str(review.body) || null,
      submitted_at: str(review.submitted_at) ? date(review.submitted_at, occurredAt) : null,
      html_url: url(review.html_url),
    },
  });
  await prisma.github_pull_requests.update({ where: { id: pull.saved.id }, data: { review_status: str(review.state).toUpperCase() || "NONE" } });
  return { ...pull, reviewer };
}

async function syncIssueComment(repository: RepositoryRecord, payload: Obj, occurredAt: Date) {
  const issueObject = obj(payload.issue);
  if (issueObject.pull_request) return null;
  const issue = await syncIssue(repository, payload, occurredAt);
  const comment = obj(payload.comment);
  const githubId = num(comment.id);
  if (!issue || !githubId) return issue;
  const author = await contributorFrom(comment.user);
  await prisma.github_issue_comments.upsert({
    where: { github_id: BigInt(githubId) },
    create: { issue_id: issue.saved.id, github_id: BigInt(githubId), author_contributor_id: author?.id ?? null, author_login: str(obj(comment.user).login) || null, author_avatar_url: url(obj(comment.user).avatar_url), body: str(comment.body), html_url: url(comment.html_url) ?? issue.saved.html_url, created_at: date(comment.created_at, occurredAt), updated_at: date(comment.updated_at, occurredAt) },
    update: { body: str(comment.body), html_url: url(comment.html_url) ?? issue.saved.html_url, updated_at: date(comment.updated_at, occurredAt), author_contributor_id: author?.id ?? null, author_login: str(obj(comment.user).login) || null, author_avatar_url: url(obj(comment.user).avatar_url) },
  });
  return { ...issue, commenter: author };
}

function eventDetails(eventType: string, payload: Obj) {
  const issue = obj(payload.issue);
  const pull = obj(payload.pull_request);
  const check = obj(payload.check_run);
  const workflow = obj(payload.workflow_run);
  const commits = Array.isArray(payload.commits) ? payload.commits.map(obj) : [];
  if (eventType === "issues" || (eventType === "issue_comment" && !issue.pull_request)) return {
    entityType: "TASK", entityNumber: num(issue.number), title: str(issue.title) || `Task #${num(issue.number) ?? ""}`.trim(), body: str(issue.body) || null, htmlUrl: url(issue.html_url), occurredAt: date(issue.updated_at || issue.created_at, new Date()),
  };
  if (eventType.startsWith("pull_request") || (eventType === "issue_comment" && issue.pull_request)) return {
    entityType: "PULL_REQUEST", entityNumber: num(pull.number || issue.number), title: str(pull.title || issue.title) || `Pull request #${num(pull.number || issue.number) ?? ""}`.trim(), body: str(pull.body || issue.body) || null, htmlUrl: url(pull.html_url || issue.html_url), occurredAt: date(pull.updated_at || issue.updated_at || pull.created_at, new Date()),
  };
  if (eventType === "push") return {
    entityType: "COMMIT", entityNumber: null, title: str(obj(commits.at(-1)).message) || str(payload.ref) || "Commit pushed", body: commits.map((commit) => str(commit.message)).filter(Boolean).join("\n").slice(0, 6000) || null, htmlUrl: url(payload.compare), occurredAt: date(obj(commits.at(-1)).timestamp, new Date()),
  };
  return {
    entityType: eventType === "check_run" || eventType === "workflow_run" ? "CHECK" : eventType === "deployment_status" ? "DEPLOYMENT" : "ACTIVITY",
    entityNumber: null,
    title: str(check.name || workflow.name || payload.ref || eventType),
    body: str(check.output && obj(check.output).summary || workflow.conclusion || null) || null,
    htmlUrl: url(check.html_url || workflow.html_url || payload.html_url),
    occurredAt: date(check.completed_at || workflow.updated_at, new Date()),
  };
}

export async function syncGithubWebhookNative(delivery: { delivery_id: string; repository: string; event_type: string; received_at: Date }, payload: Obj) {
  const payloadRepository = obj(payload.repository);
  const repositoryGithubId = num(payloadRepository.id);
  const repository = await prisma.github_repositories.findFirst({
    where: repositoryGithubId ? { github_id: BigInt(repositoryGithubId) } : { full_name: { equals: delivery.repository, mode: "insensitive" } },
    select: { id: true, workspace_id: true, github_id: true, full_name: true },
  });
  if (!repository) return null;

  const eventType = delivery.event_type;
  const details = eventDetails(eventType, payload);
  const occurredAt = details.occurredAt ?? delivery.received_at;
  const sender = await contributorFrom(payload.sender);
  const alreadyRecorded = await prisma.github_activity_events.findUnique({ where: { delivery_id: delivery.delivery_id }, select: { id: true } });

  let linkedPerson = sender;
  let issueResult: Awaited<ReturnType<typeof syncIssue>> | null = null;
  let pullResult: Awaited<ReturnType<typeof syncPullRequest>> | null = null;
  let reviewResult: Awaited<ReturnType<typeof syncReview>> | null = null;
  let commentResult: Awaited<ReturnType<typeof syncIssueComment>> | null = null;
  if (eventType === "issues") {
    issueResult = await syncIssue(repository, payload, occurredAt);
    linkedPerson = issueResult?.author ?? sender;
  } else if (eventType === "pull_request") {
    pullResult = await syncPullRequest(repository, payload, occurredAt);
    linkedPerson = pullResult?.author ?? sender;
  } else if (eventType === "pull_request_review") {
    reviewResult = await syncReview(repository, payload, occurredAt);
    linkedPerson = (reviewResult && "reviewer" in reviewResult ? reviewResult.reviewer : null) ?? reviewResult?.author ?? sender;
  } else if (eventType === "issue_comment") {
    commentResult = await syncIssueComment(repository, payload, occurredAt);
    linkedPerson = (commentResult && "commenter" in commentResult ? commentResult.commenter : null) ?? commentResult?.author ?? sender;
  }

  await prisma.github_activity_events.upsert({
    where: { delivery_id: delivery.delivery_id },
    create: {
      workspace_id: repository.workspace_id,
      repository_id: repository.id,
      delivery_id: delivery.delivery_id,
      event_type: eventType,
      action: str(payload.action) || null,
      entity_type: details.entityType,
      entity_number: details.entityNumber,
      actor_contributor_id: linkedPerson?.id ?? null,
      actor_login: linkedPerson?.login ?? (str(obj(payload.sender).login) || null),
      actor_avatar_url: linkedPerson?.avatar_url ?? url(obj(payload.sender).avatar_url),
      title: details.title,
      body: details.body,
      html_url: details.htmlUrl,
      occurred_at: occurredAt,
    },
    update: {},
  });

  if (!alreadyRecorded && linkedPerson) {
    const kind = eventType === "issues" ? "ISSUE" : eventType === "pull_request" ? "PR" : eventType === "pull_request_review" ? "REVIEW" : "ACTIVITY";
    await touchRepositoryContributor(repository.id, linkedPerson.id, kind, occurredAt);
    if (eventType === "pull_request" && obj(payload.pull_request).merged === true) {
      await prisma.github_repository_contributors.updateMany({ where: { repository_id: repository.id, contributor_id: linkedPerson.id }, data: { prs_merged: { increment: 1 } } });
    }
  }

  if (!alreadyRecorded) {
    const action = str(payload.action);
    const issue = issueResult?.saved ?? commentResult?.saved;
    const pull = pullResult?.saved ?? reviewResult?.saved;
    const actorUserId = sender?.user_id ?? linkedPerson?.user_id ?? null;

    if (eventType === "issue_comment" && commentResult && "commenter" in commentResult) {
      const recipientId = await notificationUserForContributor(commentResult.saved.author_contributor_id);
      await notifyGithubUser(recipientId, commentResult.commenter?.user_id, "TASK_COMMENT", `New comment on #${commentResult.saved.number}`, commentResult.saved.title, `/tasks/${commentResult.saved.id}`, { repositoryId: repository.id, issueId: commentResult.saved.id });
    }

    if (eventType === "pull_request_review" && reviewResult && "reviewer" in reviewResult) {
      const recipientId = await notificationUserForContributor(reviewResult.saved.author_contributor_id);
      const state = str(obj(payload.review).state).toUpperCase();
      await notifyGithubUser(recipientId, reviewResult.reviewer?.user_id, state === "CHANGES_REQUESTED" ? "PULL_REQUEST_CHANGES_REQUESTED" : "PULL_REQUEST_REVIEW", state === "CHANGES_REQUESTED" ? `Changes requested on PR #${reviewResult.saved.number}` : `New review on PR #${reviewResult.saved.number}`, reviewResult.saved.title, "/pull-requests", { repositoryId: repository.id, pullRequestId: reviewResult.saved.id });
    }

    if (eventType === "pull_request" && pull) {
      if (obj(payload.pull_request).merged === true) {
        const recipientId = await notificationUserForContributor(pull.author_contributor_id);
        await notifyGithubUser(recipientId, actorUserId, "PULL_REQUEST_MERGED", `Your PR #${pull.number} was merged`, pull.title, "/pull-requests", { repositoryId: repository.id, pullRequestId: pull.id });
      }
      if (action === "review_requested") {
        const requestedReviewer = await contributorFrom(payload.requested_reviewer);
        await notifyGithubUser(requestedReviewer?.user_id, actorUserId, "PULL_REQUEST_REVIEW_REQUESTED", `Review requested for PR #${pull.number}`, pull.title, "/pull-requests", { repositoryId: repository.id, pullRequestId: pull.id });
      }
    }

    if (eventType === "issues" && issue) {
      if (action === "assigned") {
        const assignee = await contributorFrom(payload.assignee);
        await notifyGithubUser(assignee?.user_id, actorUserId, "TASK_ASSIGNED", `You were assigned to #${issue.number}`, issue.title, `/tasks/${issue.id}`, { repositoryId: repository.id, issueId: issue.id });
      }
      if (action === "closed") {
        const assignees = jsonActors(obj(payload.issue).assignees).map((person) => person.login);
        const recipients = await notificationUsersForLogins(assignees);
        await Promise.all(recipients.map((recipient) => notifyGithubUser(recipient.id, actorUserId, "TASK_CLOSED", `Task #${issue.number} was closed`, issue.title, `/tasks/${issue.id}`, { repositoryId: repository.id, issueId: issue.id })));
      }
    }
  }

  await prisma.github_repositories.update({ where: { id: repository.id }, data: { sync_state: "READY", last_synced_at: new Date(), last_sync_error: null } });
  return { workspaceId: repository.workspace_id, repositoryId: repository.id };
}
