import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import {
  getDiscoveryIssues,
  getContributorProfile,
  putContributorProfile,
  postContributorProfileSync,
  getIssueDetail,
  getSavedIssues,
  postSaveIssue,
  deleteSaveIssue,
  postIssueFeedback,
} from "../controllers/github-discovery.controller.js";

const router = Router();

// All discovery endpoints require an authenticated user
router.use(requireAuth);

router.get("/github/discovery/issues", getDiscoveryIssues);
router.get("/github/discovery/profile", getContributorProfile);
router.put("/github/discovery/profile", putContributorProfile);
router.post("/github/discovery/profile/sync", postContributorProfileSync);
router.get("/github/discovery/issues/:owner/:repo/:number", getIssueDetail);
router.get("/github/discovery/saved", getSavedIssues);
router.post("/github/discovery/saved", postSaveIssue);
router.delete("/github/discovery/saved/:issueKey", deleteSaveIssue);
router.post("/github/discovery/feedback", postIssueFeedback);

export default router;
