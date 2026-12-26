import { z } from "zod";
import { ROLES } from "../types/role.js";

export const CreateWorkspaceSchema = z.object({
  name: z.string().trim().min(1, "Workspace name is required").max(100, "Workspace name must be 100 characters or fewer"),
});

export const UpdateWorkspaceSchema = z.object({
  name: z.string().trim().min(1, "Workspace name is required").max(100, "Workspace name must be 100 characters or fewer"),
});

export type CreateWorkspaceBody = z.infer<
  typeof CreateWorkspaceSchema
>;

export type UpdateWorkspaceBody = z.infer<typeof UpdateWorkspaceSchema>;


export const UpdateWorkspaceMemberRoleSchema = z.object({
  role: z.enum(ROLES).refine(
    (role) => role !== "OWNER",
    "Cannot assign OWNER role through this endpoint",
  ),
});

export type UpdateWorkspaceMemberRoleBody = z.infer<
  typeof UpdateWorkspaceMemberRoleSchema
>;