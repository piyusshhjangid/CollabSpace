import { describe, expect, it } from "vitest";
import { prisma } from "../src/db/prisma.js";
import { syncGithubWebhookNative } from "../src/services/github-webhook-sync.service.js";
import { createUser, createWorkspace } from "./factories.js";

async function repositoryFixture() {
  const maintainer = await createUser({ name: "Webhook Maintainer" });
  const workspace = await createWorkspace(maintainer.id, "Webhook reliability test");
  const repository = await prisma.github_repositories.create({
    data: {
      workspace_id: workspace.id,
      connected_by: maintainer.id,
      github_id: 7000001n,
      owner_login: "webhook-owner",
      name: "webhook-repository",
      full_name: "webhook-owner/webhook-repository",
      html_url: "https://github.com/webhook-owner/webhook-repository",
      sync_state: "READY",
    },
  });
  await prisma.github_repository_members.create({ data: { repository_id: repository.id, user_id: maintainer.id, role: "MAINTAINER" } });
  return { repository, workspace };
}

function issuePayload(state: "open" | "closed", updatedAt: string) {
  const actor = { id: 700001, login: "contributor", avatar_url: "https://avatars.example.test/contributor", html_url: "https://github.com/contributor" };
  return {
    action: state === "open" ? "reopened" : "closed",
    sender: actor,
    repository: { id: 7000001, full_name: "webhook-owner/webhook-repository" },
    issue: {
      id: 700010,
      number: 42,
      title: "Synchronize webhook state",
      body: "Regression coverage",
      user: actor,
      assignees: [],
      labels: [],
      state,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: updatedAt,
      closed_at: state === "closed" ? updatedAt : null,
      html_url: "https://github.com/webhook-owner/webhook-repository/issues/42",
    },
  };
}

describe("GitHub webhook reliability", () => {
  it("records a duplicate delivery only once", async () => {
    await repositoryFixture();
    const delivery = { delivery_id: "delivery-duplicate-001", repository: "webhook-owner/webhook-repository", event_type: "issues", received_at: new Date("2026-02-01T00:00:00.000Z") };
    const payload = issuePayload("closed", "2026-02-01T00:00:00.000Z");

    await syncGithubWebhookNative(delivery, payload);
    await syncGithubWebhookNative(delivery, payload);

    expect(await prisma.github_activity_events.count({ where: { delivery_id: delivery.delivery_id } })).toBe(1);
    expect(await prisma.github_issues.count({ where: { number: 42 } })).toBe(1);
  });

  it("does not let an older event overwrite the newest issue state", async () => {
    await repositoryFixture();
    await syncGithubWebhookNative(
      { delivery_id: "delivery-newer-001", repository: "webhook-owner/webhook-repository", event_type: "issues", received_at: new Date("2026-02-02T00:00:00.000Z") },
      issuePayload("closed", "2026-02-02T00:00:00.000Z"),
    );
    await syncGithubWebhookNative(
      { delivery_id: "delivery-older-001", repository: "webhook-owner/webhook-repository", event_type: "issues", received_at: new Date("2026-02-03T00:00:00.000Z") },
      issuePayload("open", "2026-02-01T00:00:00.000Z"),
    );

    const issue = await prisma.github_issues.findFirst({ where: { number: 42 } });
    expect(issue?.state).toBe("closed");
    expect(issue?.updated_at.toISOString()).toBe("2026-02-02T00:00:00.000Z");
  });
});
