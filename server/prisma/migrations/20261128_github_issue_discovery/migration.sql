-- CreateTable
CREATE TABLE "github_user_contributor_profiles" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "technologies" JSONB NOT NULL DEFAULT '[]'::JSONB,
  "topics" JSONB NOT NULL DEFAULT '[]'::JSONB,
  "experience_level" VARCHAR(32) NOT NULL DEFAULT 'INTERMEDIATE',
  "learning_goals" JSONB NOT NULL DEFAULT '[]'::JSONB,
  "preferred_issue_types" JSONB NOT NULL DEFAULT '["good first issue", "help wanted", "bug"]'::JSONB,
  "experience_summary" TEXT,
  "inferred_from_github" BOOLEAN NOT NULL DEFAULT true,
  "last_synced_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "github_user_contributor_profiles_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fk_github_user_contributor_profiles_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "uq_github_user_contributor_profiles_user" ON "github_user_contributor_profiles"("user_id");
CREATE INDEX "idx_github_contributor_profile_user" ON "github_user_contributor_profiles"("user_id");

-- CreateTable
CREATE TABLE "github_saved_issues" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "issue_key" VARCHAR(255) NOT NULL,
  "github_id" VARCHAR(64),
  "repository_owner" VARCHAR(255) NOT NULL,
  "repository_name" VARCHAR(255) NOT NULL,
  "repository_full_name" VARCHAR(255) NOT NULL,
  "number" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "body_snippet" TEXT,
  "html_url" TEXT NOT NULL,
  "state" VARCHAR(16) NOT NULL DEFAULT 'open',
  "language" VARCHAR(100),
  "labels" JSONB NOT NULL DEFAULT '[]'::JSONB,
  "author_login" VARCHAR(255),
  "author_avatar_url" TEXT,
  "comments_count" INTEGER NOT NULL DEFAULT 0,
  "reactions_count" INTEGER NOT NULL DEFAULT 0,
  "is_assigned" BOOLEAN NOT NULL DEFAULT false,
  "match_reason" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "github_saved_issues_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fk_github_saved_issues_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "uq_github_saved_issues_user_key" ON "github_saved_issues"("user_id", "issue_key");
CREATE INDEX "idx_github_saved_issues_user_time" ON "github_saved_issues"("user_id", "created_at" DESC);

-- CreateTable
CREATE TABLE "github_issue_feedback" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "issue_key" VARCHAR(255) NOT NULL,
  "feedback_type" VARCHAR(32) NOT NULL,
  "reason" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "github_issue_feedback_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fk_github_issue_feedback_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "idx_github_issue_feedback_user_key" ON "github_issue_feedback"("user_id", "issue_key");
