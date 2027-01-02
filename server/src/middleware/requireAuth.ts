import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { unauthorized } from "../lib/AppError.js";
import { isSessionLive } from "../services/auth.service.js";

interface JwtPayload {
  sub: string;
  sid?: unknown;
}

export const requireAuth: RequestHandler = async (req, _res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw unauthorized("Authentication required");
  }

  const token = authHeader.substring(7);

  const jwtSecret = process.env.JWT_SECRET;

  if (!jwtSecret) {
    throw new Error("JWT_SECRET is not configured");
  }

  let decoded: JwtPayload;

  try {
    decoded = jwt.verify(token, jwtSecret) as JwtPayload;

    if (!decoded.sub) {
      throw unauthorized("Invalid token");
    }
  } catch {
    throw unauthorized("Invalid or expired token");
  }

  if (!(await isSessionLive(decoded.sid))) {
    throw unauthorized("Invalid or expired token");
  }

  req.user = {
    id: decoded.sub,
  };

  next();
};