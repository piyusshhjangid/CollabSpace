CREATE TABLE "github_repository_members" (
  "repository_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "role" VARCHAR(20) NOT NULL DEFAULT 'CONTRIBUTOR',
  "can_create_issues" BOOLEAN NOT NULL DEFAULT true,
  "can_manage_settings" BOOLEAN NOT NULL DEFAULT false,
  "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "github_repository_members_pkey" PRIMARY KEY ("repository_id", "user_id"),
  CONSTRAINT "fk_github_repository_members_repository" FOREIGN KEY ("repository_id") REFERENCES "github_repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "fk_github_repository_members_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "idx_github_repository_members_user" ON "github_repository_members"("user_id", "joined_at" DESC);

CREATE TABLE "github_issue_claims" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "issue_id" UUID NOT NULL,
  "requester_id" UUID NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  "message" TEXT,
  "decided_by" UUID,
  "decision_note" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decided_at" TIMESTAMPTZ(6),
  CONSTRAINT "github_issue_claims_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fk_github_issue_claims_issue" FOREIGN KEY ("issue_id") REFERENCES "github_issues"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "fk_github_issue_claims_requester" FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "fk_github_issue_claims_decider" FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "idx_github_issue_claims_issue_status" ON "github_issue_claims"("issue_id", "status", "created_at" DESC);
CREATE INDEX "idx_github_issue_claims_requester" ON "github_issue_claims"("requester_id", "status", "created_at" DESC);

CREATE TABLE "github_notifications" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "type" VARCHAR(64) NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT,
  "href" TEXT,
  "metadata" JSONB NOT NULL DEFAULT '{}'::JSONB,
  "read_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "github_notifications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fk_github_notifications_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "idx_github_notifications_user" ON "github_notifications"("user_id", "read_at", "created_at" DESC);

CREATE TABLE "github_repository_invite_codes" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "repository_id" UUID NOT NULL,
  "created_by" UUID NOT NULL,
  "code_hash" VARCHAR(64) NOT NULL,
  "expires_at" TIMESTAMPTZ(6),
  "max_uses" INTEGER NOT NULL DEFAULT 50,
  "uses" INTEGER NOT NULL DEFAULT 0,
  "revoked_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "github_repository_invite_codes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fk_github_repository_invites_repository" FOREIGN KEY ("repository_id") REFERENCES "github_repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "fk_github_repository_invites_creator" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "uq_github_repository_invite_code_hash" ON "github_repository_invite_codes"("code_hash");
CREATE INDEX "idx_github_repository_invites_repository" ON "github_repository_invite_codes"("repository_id", "created_at" DESC);

INSERT INTO "github_repository_members" ("repository_id", "user_id", "role")
SELECT "id", "connected_by", 'MAINTAINER'
FROM "github_repositories"
ON CONFLICT ("repository_id", "user_id") DO NOTHING;
