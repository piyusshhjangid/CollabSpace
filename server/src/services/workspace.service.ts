import {
  createWorkspaceWithOwner,
  findWorkspacesByUser,
  findWorkspaceMembership,
  removeWorkspaceMember,
  deleteWorkspace,
  updateWorkspace,
  getWorkspaceOverviewCounts,
  updateWorkspaceMemberRole,
} from "../repositories/workspace.repository.js";

import { badRequest, forbidden } from "../lib/AppError.js";
import { normalizeRole } from "../types/role.js";
import { writeAuditLog } from "./audit.service.js";

import { prisma } from "../db/prisma.js";
import { notFound } from "../lib/AppError.js";
import type { Role } from "../types/role.js";

export async function createWorkspaceService(
  userId: string,
  name: string,
) {
  if (name.trim() === "") {
    throw badRequest("Workspace name is required");
  }

  const result = await createWorkspaceWithOwner(
    userId,
    name.trim(),
  );

  const role = normalizeRole(result.membership.role);

  if (!role) {
    throw new Error(
      `Invalid workspace role: ${result.membership.role}`,
    );
  }

  await writeAuditLog({
    workspaceId: result.workspace.id,
    actorId: userId,
    action: "WORKSPACE_CREATED",
    targetType: "WORKSPACE",
    targetId: result.workspace.id,
    metadata: {
      name: result.workspace.name,
    },
  });



  return {
    id: result.workspace.id,
    name: result.workspace.name,
    createdAt: result.workspace.created_at,
    role,
  };
}

export async function getUserWorkspacesService(
  userId: string,
) {
  return findWorkspacesByUser(userId);
}

export async function getWorkspaceOverviewService(workspaceId: string) {
  return getWorkspaceOverviewCounts(workspaceId);
}

export async function updateWorkspaceService(workspaceId: string, actorUserId: string, name: string) {
  if (!name.trim()) throw badRequest("Workspace name is required");
  const updated = await updateWorkspace(workspaceId, name.trim());
  await writeAuditLog({ workspaceId, actorId: actorUserId, action: "WORKSPACE_UPDATED", targetType: "WORKSPACE", targetId: workspaceId, metadata: { name: updated.name } });
  return { id: updated.id, name: updated.name };
}

export async function removeWorkspaceMemberService(
  workspaceId: string,
  targetUserId: string,
  actorUserId: string,
) {
  const membership = await findWorkspaceMembership(
    workspaceId,
    targetUserId,
  );

  if (!membership) {
    throw badRequest("Member not found");
  }

  const role = normalizeRole(membership.role);

  if (!role) {
    throw badRequest("Invalid workspace role");
  }

  if (role === "OWNER") {
    throw forbidden("Workspace owner cannot be removed");
  }

  await removeWorkspaceMember(
    workspaceId,
    targetUserId,
  );


  await writeAuditLog({
    workspaceId,
    actorId: actorUserId,
    action: "MEMBER_REMOVED",
    targetType: "WORKSPACE_MEMBER",
    targetId: targetUserId,
    metadata: {},
  });

return {
    workspaceId,
    userId: targetUserId,
  };
}

export async function deleteWorkspaceService(
  workspaceId: string,
  actorUserId: string,
) {
  await writeAuditLog({
    workspaceId,
    actorId: actorUserId,
    action: "WORKSPACE_DELETED",
    targetType: "WORKSPACE",
    targetId: workspaceId,
    metadata: {},
  });


  await deleteWorkspace(workspaceId);

  return {
    workspaceId,
  };
}

export async function updateWorkspaceMemberRoleService(
  workspaceId: string,
  targetUserId: string,
  actorUserId: string,
  newRole: Role,
) {
  return prisma.$transaction(async (tx) => {
    // 1. Prevent changing your own role
    if (actorUserId === targetUserId) {
      throw forbidden("You cannot change your own role");
    }

    // 2. Fetch actor membership inside the transaction
    const actorMembership = await tx.workspace_members.findUnique({
      where: {
        user_id_workspace_id: {
          user_id: actorUserId,
          workspace_id: workspaceId,
        },
      },
    });

    if (!actorMembership) {
      throw forbidden("You are not a member of this workspace");
    }

    const actorRole = normalizeRole(actorMembership.role);

    if (!actorRole) {
      throw badRequest("Invalid actor role");
    }

    // 3. Only OWNER and ADMIN can manage roles
    if (actorRole !== "OWNER" && actorRole !== "ADMIN") {
      throw forbidden("You cannot manage member roles");
    }

    // 4. Fetch target membership
    const targetMembership = await tx.workspace_members.findUnique({
      where: {
        user_id_workspace_id: {
          user_id: targetUserId,
          workspace_id: workspaceId,
        },
      },
    });

    if (!targetMembership) {
      throw notFound("Workspace member not found");
    }

    const currentRole = normalizeRole(targetMembership.role);

    if (!currentRole) {
      throw badRequest("Invalid target member role");
    }

    // 5. OWNER role cannot be changed
    if (currentRole === "OWNER") {
      throw forbidden("Workspace owner role cannot be changed");
    }

    // 6. ADMIN restrictions
    if (actorRole === "ADMIN") {
      if (currentRole === "ADMIN") {
        throw forbidden("Admin cannot modify another admin");
      }

      if (newRole === "ADMIN") {
        throw forbidden("Admin cannot assign ADMIN role");
      }
    }

    // 7. Handle unchanged role
    if (currentRole === newRole) {
      return {
        workspaceId,
        userId: targetUserId,
        previousRole: currentRole,
        role: currentRole,
        unchanged: true,
      };
    }

    // 8. Update role
    await updateWorkspaceMemberRole(
      workspaceId,
      targetUserId,
      newRole,
      tx,
    );

    // 9. Write audit log in the same transaction
    await writeAuditLog(
      {
        workspaceId,
        actorId: actorUserId,
        action: "MEMBER_ROLE_UPDATED",
        targetType: "WORKSPACE_MEMBER",
        targetId: targetUserId,
        metadata: {
          previousRole: currentRole,
          newRole,
        },
      },
      tx,
    );

    return {
      workspaceId,
      userId: targetUserId,
      previousRole: currentRole,
      role: newRole,
      unchanged: false,
    };
  });
}