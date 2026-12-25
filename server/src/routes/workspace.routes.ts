import { Router } from "express";

import {
  getWorkspaces,
  createWorkspace,
  getCurrentWorkspace,
  getWorkspaceOverview,
  removeWorkspaceMember,
  deleteWorkspace,
  updateWorkspace,
  getWorkspaceMembers,
} from "../controllers/workspace.controller.js";

import { requireAuth } from "../middleware/requireAuth.js";
import { workspaceContext } from "../middleware/workspaceContext.js";
import { requirePermission } from "../middleware/requirePermission.js";
import { validateBody } from "../middleware/validateBody.js";

import { CreateWorkspaceSchema, UpdateWorkspaceSchema } from "../schemas/workspace.schema.js";

const router = Router();

router.get(
  "/",
  requireAuth,
  getWorkspaces,
);

router.patch(
  "/:workspaceId",
  requireAuth,
  workspaceContext,
  requirePermission("EDIT_WORKSPACE"),
  validateBody(UpdateWorkspaceSchema),
  updateWorkspace,
);

router.post(
  "/",
  requireAuth,
  validateBody(CreateWorkspaceSchema),
  createWorkspace,
);

router.get(
  "/:workspaceId/me",
  requireAuth,
  workspaceContext,
  getCurrentWorkspace,
);

router.get(
  "/:workspaceId/overview",
  requireAuth,
  workspaceContext,
  getWorkspaceOverview,
);

router.delete(
  "/:workspaceId/members/:userId",
  requireAuth,
  workspaceContext,
  requirePermission("REMOVE_MEMBER"),
  removeWorkspaceMember,
);

router.delete(
  "/:workspaceId",
  requireAuth,
  workspaceContext,
  requirePermission("DELETE_WORKSPACE"),
  deleteWorkspace,
);

router.get(
  "/:workspaceId/members",
  requireAuth,
  workspaceContext,
  getWorkspaceMembers,
);

export default router;
