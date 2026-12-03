import { Router } from "express";
import { register, login, refresh, logout, startGithubAuthorization, githubAuthorizationCallback, getGithubAccount, removeGithubAccount } from "../controllers/auth.controller.js";
import { validateBody } from "../middleware/validateBody.js";
import { RegisterSchema, LoginSchema, RefreshTokenSchema, GithubOAuthStartSchema } from "../schemas/auth.schema.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { requireAuth } from "../middleware/requireAuth.js";

const router = Router();

router.post("/register", rateLimit({ scope: "register", limit: 5 }), validateBody(RegisterSchema), register);
router.post("/login", rateLimit({ scope: "login", limit: 10 }), validateBody(LoginSchema), login);
router.post("/github/start", rateLimit({ scope: "github-oauth", limit: 10 }), validateBody(GithubOAuthStartSchema), (req, res, next) => {
  if (req.body.intent === "LINK") return requireAuth(req, res, next);
  next();
}, startGithubAuthorization);
router.get("/github/callback", rateLimit({ scope: "github-oauth-callback", limit: 30 }), githubAuthorizationCallback);
router.get("/github/account", requireAuth, getGithubAccount);
router.delete("/github/account", requireAuth, removeGithubAccount);
router.post(
  "/refresh",
  validateBody(RefreshTokenSchema),
  refresh,
);
router.post(
  "/logout",
  validateBody(RefreshTokenSchema),
  logout,
);

export default router;
