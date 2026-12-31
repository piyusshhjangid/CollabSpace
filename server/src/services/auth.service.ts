import { unauthorized } from "../lib/AppError.js";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import { z } from "zod";
import {
  createRefreshToken,
  hasLiveRefreshToken,
  revokeRefreshTokenFamily,
  rotateRefreshToken,
} from "../repositories/refreshToken.repository.js";
import { writeAuditLog } from "./audit.service.js";

function generateRefreshToken() {
  return crypto.randomBytes(32).toString("hex");
}

export async function isSessionLive(sid: unknown) {
  // No session id: issued before the upgrade or by an old instance, gone after 15 minutes.
  if (sid === undefined) return true;
  const familyId = z.uuid().safeParse(sid);
  return familyId.success && hasLiveRefreshToken(familyId.data);
}

export async function issueUserSession(user: { id: string; name: string; email: string | null }, action = "AUTH_GITHUB_LOGIN") {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) throw new Error("JWT_SECRET is not configured");
  const refreshToken = generateRefreshToken();
  const refreshTokenExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const { family_id: sid } = await createRefreshToken(user.id, refreshToken, refreshTokenExpiresAt);
  const accessToken = jwt.sign({ sub: user.id, sid }, jwtSecret, { expiresIn: "15m" });
  await writeAuditLog({ actorId: user.id, action, targetType: "USER", targetId: user.id, metadata: { provider: action === "AUTH_GITHUB_LOGIN" ? "GITHUB" : undefined } });
  return { accessToken, refreshToken, user: { id: user.id, name: user.name, email: user.email ?? "" } };
}

export async function refreshAccessToken(
  refreshToken: string,
) {
  const jwtSecret = process.env.JWT_SECRET;

  if (!jwtSecret) {
    throw new Error(
      "JWT_SECRET is not configured",
    );
  }

  const nextRefreshToken = generateRefreshToken();

  const nextRefreshTokenExpiresAt = new Date(
    Date.now() + 7 * 24 * 60 * 60 * 1000,
  );

  const rotated = await rotateRefreshToken(
    refreshToken,
    nextRefreshToken,
    nextRefreshTokenExpiresAt,
  );

  if (!rotated?.rotated) {
    if (rotated?.revoked) {
      try {
        await writeAuditLog({
          actorId: rotated.userId,
          action: "AUTH_REFRESH_TOKEN_REUSE",
          targetType: "USER",
          targetId: rotated.userId,
          metadata: {},
        });
      } catch {
        console.error("Unable to record refresh token reuse");
      }
    }
    throw unauthorized("Invalid refresh token");
  }

  const accessToken = jwt.sign(
    {
      sub: rotated.userId,
      sid: rotated.familyId,
    },
    jwtSecret,
    {
      expiresIn: "15m",
    },
  );

  return {
    accessToken,
    refreshToken: nextRefreshToken,
  };
}

export async function logoutUser(
  refreshToken: string,
) {
  const userId =
    await revokeRefreshTokenFamily(refreshToken);

  if (!userId) {
    return;
  }

  await writeAuditLog({
    actorId: userId,
    action: "AUTH_LOGOUT",
    targetType: "USER",
    targetId: userId,
    metadata: {},
  });
}
