import { prisma } from "../db/prisma.js";
import { normalizeRole } from "../types/role.js";

export async function findWorkspacesByUser(userId: string) {
  const memberships = await prisma.workspace_members.findMany({
    where: {
      user_id: userId,
    },
    include: {
      workspaces: true,
    },
    orderBy: {
      created_at: "desc",
    },
  });

  return memberships.map((membership) => {
    const role = normalizeRole(membership.role);

    if (!role) {
      throw new Error(`Invalid workspace role: ${membership.role}`);
    }

    return {
      id: membership.workspaces.id,
      name: membership.workspaces.name,
      createdAt: membership.workspaces.created_at,
      role,
    };
  });
}

export async function createWorkspaceWithOwner(
  userId: string,
  name: string,
) {
  return prisma.$transaction(async (tx) => {
    const workspace = await tx.workspaces.create({
      data: {
        name,
      },
    });

    const membership = await tx.workspace_members.create({
      data: {
        user_id: userId,
        workspace_id: workspace.id,
        role: "OWNER",
      },
    });

    return {
      workspace,
      membership,
    };
  });
}

export async function updateWorkspace(workspaceId: string, name: string) {
  return prisma.workspaces.update({ where: { id: workspaceId }, data: { name } });
}

export async function findWorkspaceMembership(
  workspaceId: string,
  userId: string,
) {
  return prisma.workspace_members.findUnique({
    where: {
      user_id_workspace_id: {
        user_id: userId,
        workspace_id: workspaceId,
      },
    },
  });
}


export async function findWorkspaceMembers(workspaceId: string) {
  const memberships = await prisma.workspace_members.findMany({
    where: {
      workspace_id: workspaceId,
    },
    select: {
      user_id: true,
      role: true,
      created_at: true,
      users: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
    orderBy: {
      created_at: "asc",
    },
  });

  return memberships.map((membership) => {
    const role = normalizeRole(membership.role);

    if (!role) {
      throw new Error(`Invalid workspace role: ${membership.role}`);
    }

    return {
      userId: membership.users.id,
      name: membership.users.name,
      email: membership.users.email,
      role,
      joinedAt: membership.created_at,
    };
  });
}


export async function getWorkspaceOverviewCounts(workspaceId: string) {
  const [taskCount, completedTaskCount, projectCount, memberCount] = await Promise.all([
    prisma.tasks.count({ where: { workspace_id: workspaceId } }),
    prisma.tasks.count({ where: { workspace_id: workspaceId, completed: true } }),
    prisma.projects.count({ where: { workspace_id: workspaceId } }),
    prisma.workspace_members.count({ where: { workspace_id: workspaceId } }),
  ]);

  return {
    taskCount,
    completedTaskCount,
    openTaskCount: taskCount - completedTaskCount,
    projectCount,
    memberCount,
    completionRate: taskCount ? Math.round((completedTaskCount / taskCount) * 100) : 0,
  };
}

export async function removeWorkspaceMember(
  workspaceId: string,
  userId: string,
) {
  return prisma.workspace_members.deleteMany({
    where: {
      workspace_id: workspaceId,
      user_id: userId,
    },
  });
}

export async function deleteWorkspace(workspaceId: string) {
  return prisma.$transaction(async (tx) => {
    await tx.tasks.deleteMany({
      where: {
        workspace_id: workspaceId,
      },
    });

    await tx.projects.deleteMany({
      where: {
        workspace_id: workspaceId,
      },
    });

    await tx.invitations.deleteMany({
      where: {
        workspace_id: workspaceId,
      },
    });

    await tx.workspace_members.deleteMany({
      where: {
        workspace_id: workspaceId,
      },
    });

    return tx.workspaces.delete({
      where: {
        id: workspaceId,
      },
    });
  });
}
