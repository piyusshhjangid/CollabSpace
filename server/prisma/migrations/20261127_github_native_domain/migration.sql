ALTER TABLE "users"
  ADD COLUMN "email_verified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "github_user_id" BIGINT,
  ADD COLUMN "github_username" VARCHAR(255),
  ADD COLUMN "github_display_name" TEXT,
  ADD COLUMN "github_avatar_url" TEXT,
  ADD COLUMN "github_profile_url" TEXT;

CREATE UNIQUE INDEX "uq_users_github_user_id" ON "users"("github_user_id");

CREATE TABLE "github_accounts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "github_user_id" BIGINT NOT NULL,
  "access_token_encrypted" TEXT NOT NULL,
  "scopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "connected_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "github_accounts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fk_github_accounts_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "uq_github_accounts_user" ON "github_accounts"("user_id");
CREATE UNIQUE INDEX "uq_github_accounts_github_user" ON "github_accounts"("github_user_id");

CREATE TABLE "github_oauth_states" (
  "state_hash" VARCHAR(64) NOT NULL,
  "user_id" UUID,
  "intent" VARCHAR(16) NOT NULL DEFAULT 'LOGIN',
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "consumed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "github_oauth_states_pkey" PRIMARY KEY ("state_hash"),
  CONSTRAINT "fk_github_oauth_states_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "idx_github_oauth_states_expiry" ON "github_oauth_states"("expires_at");

CREATE TABLE "github_app_installations" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "workspace_id" UUID NOT NULL,
  "installation_id" BIGINT NOT NULL,
  "account_login" VARCHAR(255) NOT NULL,
  "account_type" VARCHAR(32) NOT NULL,
  "suspended_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "github_app_installations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fk_github_app_installations_workspace" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "uq_github_app_installation_external" ON "github_app_installations"("installation_id");
CREATE INDEX "idx_github_installations_workspace_account" ON "github_app_installations"("workspace_id", "account_login");

CREATE TABLE "github_repositories" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "workspace_id" UUID NOT NULL,
  "connected_by" UUID NOT NULL,
  "installation_id" BIGINT,
  "github_id" BIGINT NOT NULL,
  "owner_login" VARCHAR(255) NOT NULL,
  "name" VARCHAR(255) NOT NULL,
  "full_name" VARCHAR(511) NOT NULL,
  "description" TEXT,
  "default_branch" VARCHAR(255),
  "visibility" VARCHAR(32) NOT NULL DEFAULT 'public',
  "html_url" TEXT NOT NULL,
  "sync_state" VARCHAR(24) NOT NULL DEFAULT 'PENDING',
  "last_synced_at" TIMESTAMPTZ(6),
  "last_sync_error" VARCHAR(120),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "github_repositories_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fk_github_repositories_workspace" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "fk_github_repositories_connector" FOREIGN KEY ("connected_by") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "fk_github_repositories_installation" FOREIGN KEY ("installation_id") REFERENCES "github_app_installations"("installation_id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "uq_github_repositories_workspace_github_id" ON "github_repositories"("workspace_id", "github_id");
CREATE INDEX "idx_github_repositories_workspace_updated" ON "github_repositories"("workspace_id", "updated_at" DESC);
CREATE INDEX "idx_github_repositories_full_name" ON "github_repositories"("full_name");

CREATE TABLE "github_contributors" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "github_user_id" BIGINT NOT NULL,
  "login" VARCHAR(255) NOT NULL,
  "display_name" TEXT,
  "avatar_url" TEXT,
  "profile_url" TEXT NOT NULL,
  "user_id" UUID,
  "first_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "github_contributors_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fk_github_contributors_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "uq_github_contributors_github_user" ON "github_contributors"("github_user_id");
CREATE UNIQUE INDEX "uq_github_contributors_user" ON "github_contributors"("user_id");

CREATE TABLE "github_repository_contributors" (
  "repository_id" UUID NOT NULL,
  "contributor_id" UUID NOT NULL,
  "contribution_count" INTEGER NOT NULL DEFAULT 0,
  "issues_opened" INTEGER NOT NULL DEFAULT 0,
  "prs_opened" INTEGER NOT NULL DEFAULT 0,
  "prs_merged" INTEGER NOT NULL DEFAULT 0,
  "reviews_submitted" INTEGER NOT NULL DEFAULT 0,
  "last_contributed_at" TIMESTAMPTZ(6),
  CONSTRAINT "github_repository_contributors_pkey" PRIMARY KEY ("repository_id", "contributor_id"),
  CONSTRAINT "fk_github_repo_contributors_repository" FOREIGN KEY ("repository_id") REFERENCES "github_repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "fk_github_repo_contributors_contributor" FOREIGN KEY ("contributor_id") REFERENCES "github_contributors"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "idx_github_repo_contributors_person_time" ON "github_repository_contributors"("contributor_id", "last_contributed_at" DESC);

CREATE TABLE "github_issues" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "repository_id" UUID NOT NULL,
  "github_id" BIGINT NOT NULL,
  "number" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT,
  "author_contributor_id" UUID,
  "author_login" VARCHAR(255),
  "author_avatar_url" TEXT,
  "author_profile_url" TEXT,
  "assignees" JSONB NOT NULL DEFAULT '[]'::JSONB,
  "labels" JSONB NOT NULL DEFAULT '[]'::JSONB,
  "milestone_title" TEXT,
  "priority" VARCHAR(32),
  "state" VARCHAR(16) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  "closed_at" TIMESTAMPTZ(6),
  "html_url" TEXT NOT NULL,
  CONSTRAINT "github_issues_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fk_github_issues_repository" FOREIGN KEY ("repository_id") REFERENCES "github_repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "fk_github_issues_author" FOREIGN KEY ("author_contributor_id") REFERENCES "github_contributors"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "uq_github_issues_repo_github_id" ON "github_issues"("repository_id", "github_id");
CREATE UNIQUE INDEX "uq_github_issues_repo_number" ON "github_issues"("repository_id", "number");
CREATE INDEX "idx_github_issues_repo_state_updated" ON "github_issues"("repository_id", "state", "updated_at" DESC);
CREATE INDEX "idx_github_issues_author_updated" ON "github_issues"("author_contributor_id", "updated_at" DESC);

CREATE TABLE "github_issue_comments" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "issue_id" UUID NOT NULL,
  "github_id" BIGINT NOT NULL,
  "author_contributor_id" UUID,
  "author_login" VARCHAR(255),
  "author_avatar_url" TEXT,
  "body" TEXT NOT NULL,
  "html_url" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "github_issue_comments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fk_github_issue_comments_issue" FOREIGN KEY ("issue_id") REFERENCES "github_issues"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "fk_github_issue_comments_author" FOREIGN KEY ("author_contributor_id") REFERENCES "github_contributors"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "uq_github_issue_comments_external" ON "github_issue_comments"("github_id");
CREATE INDEX "idx_github_issue_comments_issue_time" ON "github_issue_comments"("issue_id", "created_at");

CREATE TABLE "github_pull_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "repository_id" UUID NOT NULL,
  "github_id" BIGINT NOT NULL,
  "number" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT,
  "author_contributor_id" UUID,
  "author_login" VARCHAR(255),
  "author_avatar_url" TEXT,
  "author_profile_url" TEXT,
  "head_branch" VARCHAR(255) NOT NULL,
  "base_branch" VARCHAR(255) NOT NULL,
  "is_draft" BOOLEAN NOT NULL DEFAULT false,
  "state" VARCHAR(16) NOT NULL,
  "is_merged" BOOLEAN NOT NULL DEFAULT false,
  "merge_status" VARCHAR(24) NOT NULL DEFAULT 'OPEN',
  "review_status" VARCHAR(32) NOT NULL DEFAULT 'NONE',
  "requested_reviewers" JSONB NOT NULL DEFAULT '[]'::JSONB,
  "linked_issues" JSONB NOT NULL DEFAULT '[]'::JSONB,
  "commits_count" INTEGER NOT NULL DEFAULT 0,
  "additions" INTEGER NOT NULL DEFAULT 0,
  "deletions" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  "merged_at" TIMESTAMPTZ(6),
  "closed_at" TIMESTAMPTZ(6),
  "html_url" TEXT NOT NULL,
  CONSTRAINT "github_pull_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fk_github_pr_repository" FOREIGN KEY ("repository_id") REFERENCES "github_repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "fk_github_pr_author" FOREIGN KEY ("author_contributor_id") REFERENCES "github_contributors"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "uq_github_pr_repo_github_id" ON "github_pull_requests"("repository_id", "github_id");
CREATE UNIQUE INDEX "uq_github_pr_repo_number" ON "github_pull_requests"("repository_id", "number");
CREATE INDEX "idx_github_pr_repo_state_updated" ON "github_pull_requests"("repository_id", "state", "updated_at" DESC);
CREATE INDEX "idx_github_pr_author_updated" ON "github_pull_requests"("author_contributor_id", "updated_at" DESC);

CREATE TABLE "github_pull_request_reviews" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "pull_request_id" UUID NOT NULL,
  "github_id" BIGINT NOT NULL,
  "reviewer_contributor_id" UUID,
  "reviewer_login" VARCHAR(255),
  "reviewer_avatar_url" TEXT,
  "state" VARCHAR(32) NOT NULL,
  "body" TEXT,
  "submitted_at" TIMESTAMPTZ(6),
  "html_url" TEXT,
  CONSTRAINT "github_pull_request_reviews_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fk_github_pr_reviews_pr" FOREIGN KEY ("pull_request_id") REFERENCES "github_pull_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "fk_github_pr_reviews_reviewer" FOREIGN KEY ("reviewer_contributor_id") REFERENCES "github_contributors"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "uq_github_pr_reviews_external" ON "github_pull_request_reviews"("github_id");
CREATE INDEX "idx_github_pr_reviews_pull_time" ON "github_pull_request_reviews"("pull_request_id", "submitted_at" DESC);

CREATE TABLE "github_activity_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "workspace_id" UUID NOT NULL,
  "repository_id" UUID NOT NULL,
  "delivery_id" VARCHAR(100) NOT NULL,
  "event_type" VARCHAR(80) NOT NULL,
  "action" VARCHAR(80),
  "entity_type" VARCHAR(32),
  "entity_number" INTEGER,
  "actor_contributor_id" UUID,
  "actor_login" VARCHAR(255),
  "actor_avatar_url" TEXT,
  "title" TEXT NOT NULL,
  "body" TEXT,
  "html_url" TEXT,
  "occurred_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "github_activity_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fk_github_activity_workspace" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "fk_github_activity_repository" FOREIGN KEY ("repository_id") REFERENCES "github_repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "fk_github_activity_actor" FOREIGN KEY ("actor_contributor_id") REFERENCES "github_contributors"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "uq_github_activity_delivery" ON "github_activity_events"("delivery_id");
CREATE INDEX "idx_github_activity_workspace_time" ON "github_activity_events"("workspace_id", "occurred_at" DESC);
CREATE INDEX "idx_github_activity_repo_time" ON "github_activity_events"("repository_id", "occurred_at" DESC);
CREATE INDEX "idx_github_activity_entity" ON "github_activity_events"("entity_type", "entity_number");
