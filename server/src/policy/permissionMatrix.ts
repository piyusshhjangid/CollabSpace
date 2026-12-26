import type { Role } from "../types/role.js";

export type PermissionAction =
  | "VIEW"
  | "DELETE_WORKSPACE"
  | "EDIT_WORKSPACE"
  | "INVITE_MEMBERS"
  | "CREATE_PROJECT"
  | "DELETE_PROJECT"
  | "CREATE_TASK"
  | "UPDATE_OWN_TASK"
  | "REMOVE_MEMBER"
  | "MANAGE_OUTCOMES"
  | "MANAGE_DEPENDENCIES"
  | "MANAGE_MEMBER_ROLES"
  | "CONNECT_GITHUB_REPOSITORY"
  | "CREATE_GITHUB_ISSUE"
  | "COMMENT_GITHUB_ISSUE"
  | "RESOLVE_GITHUB_ISSUE"
  | "MERGE_GITHUB_PULL_REQUEST";

export const permissionMatrix: Record<
  PermissionAction,
  Record<Role, boolean>
> = {
  VIEW: {
    OWNER: true,
    ADMIN: true,
    MEMBER: true,
    VIEWER: true,
  },

  DELETE_WORKSPACE: {
    OWNER: true,
    ADMIN: false,
    MEMBER: false,
    VIEWER: false,
  },

  EDIT_WORKSPACE: {
    OWNER: true,
    ADMIN: true,
    MEMBER: false,
    VIEWER: false,
  },

  INVITE_MEMBERS: {
    OWNER: true,
    ADMIN: true,
    MEMBER: false,
    VIEWER: false,
  },

  CREATE_PROJECT: {
    OWNER: true,
    ADMIN: true,
    MEMBER: true,
    VIEWER: false,
  },

  DELETE_PROJECT: {
    OWNER: true,
    ADMIN: true,
    MEMBER: false,
    VIEWER: false,
  },

  CREATE_TASK: {
    OWNER: true,
    ADMIN: true,
    MEMBER: true,
    VIEWER: false,
  },

  UPDATE_OWN_TASK: {
    OWNER: true,
    ADMIN: true,
    MEMBER: true,
    VIEWER: false,
  },

  REMOVE_MEMBER: {
    OWNER: true,
    ADMIN: true,
    MEMBER: false,
    VIEWER: false,
  },

  MANAGE_OUTCOMES: {
    OWNER: true,
    ADMIN: true,
    MEMBER: true,
    VIEWER: false,
  },

  MANAGE_DEPENDENCIES: {
    OWNER: true,
    ADMIN: true,
    MEMBER: true,
    VIEWER: false,
  },

  MANAGE_MEMBER_ROLES: {
    OWNER: true,
    ADMIN: true,
    MEMBER: false,
    VIEWER: false,
  },

  CONNECT_GITHUB_REPOSITORY: {
    OWNER: true,
    ADMIN: true,
    MEMBER: false,
    VIEWER: false,
  },

  CREATE_GITHUB_ISSUE: {
    OWNER: true,
    ADMIN: true,
    MEMBER: true,
    VIEWER: false,
  },

  COMMENT_GITHUB_ISSUE: {
    OWNER: true,
    ADMIN: true,
    MEMBER: true,
    VIEWER: false,
  },

  RESOLVE_GITHUB_ISSUE: {
    OWNER: true,
    ADMIN: true,
    MEMBER: false,
    VIEWER: false,
  },

  MERGE_GITHUB_PULL_REQUEST: {
    OWNER: true,
    ADMIN: true,
    MEMBER: false,
    VIEWER: false,
  },
};

export function hasPermission(role: Role, action: PermissionAction): boolean {
  return permissionMatrix[action][role] ?? false;
}
