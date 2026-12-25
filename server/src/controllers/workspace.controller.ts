import type { RequestHandler } from "express";
import type { CreateWorkspaceBody, UpdateWorkspaceBody } from "../schemas/workspace.schema.js";

import {
  createWorkspaceService,
  getUserWorkspacesService,
  removeWorkspaceMemberService,
  deleteWorkspaceService,
  updateWorkspaceService,
  getWorkspaceOverviewService,
  getWorkspaceMembersService,
} from "../services/workspace.service.js";

import {
  badRequest,
  unauthorized,
} from "../lib/AppError.js";

import type { ApiResponse } from "../types/apiResponse.js";

export const getWorkspaces: RequestHandler = async (
  req,
  res,
) => {
  const userId = req.user?.id;

  if (!userId) {
    throw unauthorized("Authentication required");
  }

  const workspaces = await getUserWorkspacesService(userId);

  const response: ApiResponse<typeof workspaces> = {
    success: true,
    message: "Workspaces fetched",
    data: workspaces,
  };

  res.json(response);
};

export const createWorkspace: RequestHandler<
  {},
  any,
  CreateWorkspaceBody
> = async (req, res) => {
  const userId = req.user?.id;

  if (!userId) {
    throw unauthorized("Authentication required");
  }

  const { name } = req.body;

  const workspace = await createWorkspaceService(
    userId,
    name,
  );

  const response: ApiResponse<typeof workspace> = {
    success: true,
    message: "Workspace created successfully",
    data: workspace,
  };

  res.status(201).json(response);
};

export const getWorkspaceMembers: RequestHandler = async (
  req,
  res,
) => {
  if (!req.workspace) {
    throw badRequest("Workspace context is required");
  }

  const members = await getWorkspaceMembersService(
    req.workspace.id,
  );

  const response: ApiResponse<typeof members> = {
    success: true,
    message: "Workspace members fetched successfully",
    data: members,
  };

  res.json(response);
};

export const updateWorkspace: RequestHandler<{ workspaceId: string }, any, UpdateWorkspaceBody> = async (req, res) => {
  const actorUserId = req.user?.id;
  const workspaceId = req.params.workspaceId;
  if (!actorUserId) throw unauthorized("Authentication required");
  if (typeof workspaceId !== "string") throw badRequest("Workspace ID is required");
  const result = await updateWorkspaceService(workspaceId, actorUserId, req.body.name);
  const response: ApiResponse<typeof result> = { success: true, message: "Workspace updated successfully", data: result };
  res.json(response);
};

export const getCurrentWorkspace: RequestHandler = async (
  req,
  res,
) => {
  if (!req.workspace) {
    throw badRequest("Workspace context is required");
  }

  const response: ApiResponse<{
    workspaceId: string;
    role: string;
  }> = {
    success: true,
    message: "Workspace role fetched",
    data: {
      workspaceId: req.workspace.id,
      role: req.workspace.role,
    },
  };

  res.json(response);
};

export const getWorkspaceOverview: RequestHandler = async (req, res) => {
  if (!req.workspace) {
    throw badRequest("Workspace context is required");
  }

  const data = await getWorkspaceOverviewService(req.workspace.id);
  const response: ApiResponse<typeof data> = {
    success: true,
    message: "Workspace overview fetched",
    data,
  };

  res.json(response);
};

export const removeWorkspaceMember: RequestHandler = async (
  req,
  res,
) => {
  const workspaceId = req.params.workspaceId;
  const targetUserId = req.params.userId;

  if (
    typeof workspaceId !== "string" ||
    typeof targetUserId !== "string"
  ) {
    throw badRequest("Workspace ID and user ID are required");
  }

  const actorUserId = req.user?.id;



  if (!actorUserId) {


    throw unauthorized("Authentication required");


  }



  const result = await removeWorkspaceMemberService(


    workspaceId,


    targetUserId,


    actorUserId,


  );

  const response: ApiResponse<typeof result> = {
    success: true,
    message: "Workspace member removed",
    data: result,
  };

  res.json(response);
};

export const deleteWorkspace: RequestHandler = async (
  req,
  res,
) => {
  const workspaceId = req.params.workspaceId;

  if (typeof workspaceId !== "string") {
    throw badRequest("Workspace ID is required");
  }

  const actorUserId = req.user?.id;



  if (!actorUserId) {


    throw unauthorized("Authentication required");


  }



  const result = await deleteWorkspaceService(


    workspaceId,


    actorUserId,


  );

  const response: ApiResponse<typeof result> = {
    success: true,
    message: "Workspace deleted successfully",
    data: result,
  };

  res.json(response);
};
