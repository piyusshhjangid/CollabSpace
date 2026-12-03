import { z } from "zod";

const uuid = z.string().uuid();

export const ConnectGithubRepositorySchema = z.object({
  githubId: z.string().regex(/^\d{1,20}$/, "Choose a repository from GitHub."),
});

export const JoinGithubRepositorySchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^CS-[A-Z0-9]{12}$/, "Enter a valid contributor code."),
});

export const CreateGithubRepositoryInviteSchema = z.object({
  expiresInDays: z.number().int().min(1).max(90).default(30),
  maxUses: z.number().int().min(1).max(500).default(50),
});

export const UpdateGithubRepositoryMemberSchema = z.object({
  canCreateIssues: z.boolean().optional(),
  canManageSettings: z.boolean().optional(),
});

export const CreateGithubIssueSchema = z.object({
  repositoryId: uuid,
  title: z.string().trim().min(1, "Task title is required.").max(256),
  body: z.string().trim().max(65_536).optional(),
  labels: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
  assignees: z.array(z.string().trim().regex(/^[A-Za-z0-9-]{1,39}$/)).max(10).optional(),
});

export const CreateGithubIssueCommentSchema = z.object({
  body: z.string().trim().min(1, "A comment cannot be empty.").max(65_536),
});

export const RequestGithubIssueClaimSchema = z.object({
  message: z.string().trim().max(2_000).optional(),
});

export const DecideGithubIssueClaimSchema = z.object({
  decision: z.enum(["APPROVE", "DECLINE"]),
  note: z.string().trim().max(2_000).optional(),
});

export const MergeGithubPullRequestSchema = z.object({
  method: z.enum(["merge", "squash", "rebase"]).default("squash"),
});

export type ConnectGithubRepositoryBody = z.infer<typeof ConnectGithubRepositorySchema>;
export type JoinGithubRepositoryBody = z.infer<typeof JoinGithubRepositorySchema>;
export type CreateGithubRepositoryInviteBody = z.infer<typeof CreateGithubRepositoryInviteSchema>;
export type UpdateGithubRepositoryMemberBody = z.infer<typeof UpdateGithubRepositoryMemberSchema>;
export type CreateGithubIssueBody = z.infer<typeof CreateGithubIssueSchema>;
export type CreateGithubIssueCommentBody = z.infer<typeof CreateGithubIssueCommentSchema>;
export type RequestGithubIssueClaimBody = z.infer<typeof RequestGithubIssueClaimSchema>;
export type DecideGithubIssueClaimBody = z.infer<typeof DecideGithubIssueClaimSchema>;
export type MergeGithubPullRequestBody = z.infer<typeof MergeGithubPullRequestSchema>;
