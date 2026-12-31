import { createHash } from "node:crypto";
import { prisma } from "../db/prisma.js";
import type { Prisma } from "../generated/client.js";

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function createRefreshToken(
  userId: string,
  token: string,
  expiresAt: Date,
) {
  return prisma.refresh_tokens.create({
    data: {
      user_id: userId,
      token_hash: hashToken(token),
      expires_at: expiresAt,
    },
  });
}

// Locks the family, not the presented row: a replayed older token and a rotation of the newest one touch different rows.
// The row is read after the lock so that it shows what the previous holder committed.
async function lockTokenFamily(tx: Prisma.TransactionClient, token: string) {
  const tokenHash = hashToken(token);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(family_id::text, 0)) FROM refresh_tokens WHERE token_hash = ${tokenHash}`;
  return tx.refresh_tokens.findUnique({
    where: {
      token_hash: tokenHash,
    },
  });
}

async function revokeFamily(tx: Prisma.TransactionClient, familyId: string) {
  const { count } = await tx.refresh_tokens.updateMany({
    where: {
      family_id: familyId,
      revoked_at: null,
    },
    data: {
      revoked_at: new Date(),
    },
  });
  return count > 0;
}

export async function hasLiveRefreshToken(familyId: string) {
  const live = await prisma.refresh_tokens.findFirst({
    where: {
      family_id: familyId,
      revoked_at: null,
    },
    select: {
      id: true,
    },
  });
  return live !== null;
}

/** Returns the user id only when the token's family still had something to revoke. */
export async function revokeRefreshTokenFamily(token: string) {
  return prisma.$transaction(async (tx) => {
    const current = await lockTokenFamily(tx, token);

    if (!current || !(await revokeFamily(tx, current.family_id))) {
      return null;
    }

    return current.user_id;
  });
}

export async function rotateRefreshToken(
  token: string,
  newToken: string,
  newExpiresAt: Date,
) {
  return prisma.$transaction(async (tx) => {
    const current = await lockTokenFamily(tx, token);

    if (!current) {
      return null;
    }

    if (current.revoked_at) {
      // Reuse. Returned rather than thrown, because a throw would roll the revocation back.
      return {
        userId: current.user_id,
        rotated: false as const,
        revoked: await revokeFamily(tx, current.family_id),
      };
    }

    const now = new Date();

    if (current.expires_at <= now) {
      return null;
    }

    await tx.refresh_tokens.update({
      where: {
        id: current.id,
      },
      data: {
        revoked_at: now,
      },
    });

    await tx.refresh_tokens.create({
      data: {
        user_id: current.user_id,
        token_hash: hashToken(newToken),
        family_id: current.family_id,
        expires_at: newExpiresAt,
      },
    });

    return {
      userId: current.user_id,
      familyId: current.family_id,
      rotated: true as const,
    };
  });
}
