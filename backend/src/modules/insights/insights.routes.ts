import { Router } from "express";
import { insightsService } from "./insights.service.js";
import { requireAuth, requireRoles } from "../../common/middlewares/auth.middleware.js";
import { sendSuccess } from "../../common/utils/response.js";

const router = Router();

// Student: readiness, topic mastery and study streak
router.get("/me", requireAuth, async (req, res, next) => {
  try {
    sendSuccess(res, await insightsService.getStudyInsights(req.user!.id));
  } catch (error) {
    next(error);
  }
});

// Student: mistakes that are due for review
router.get("/mistakes", requireAuth, async (req, res, next) => {
  try {
    sendSuccess(res, await insightsService.getMistakes(req.user!.id));
  } catch (error) {
    next(error);
  }
});

// Admin: question success rates and likely answer key errors
router.get(
  "/questions",
  requireAuth,
  requireRoles("ADMIN", "SUPER_ADMIN"),
  async (_req, res, next) => {
    try {
      sendSuccess(res, await insightsService.getQuestionQuality());
    } catch (error) {
      next(error);
    }
  }
);

export default router;
