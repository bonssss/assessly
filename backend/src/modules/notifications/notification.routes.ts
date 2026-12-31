import { Router } from "express";
import { notificationService } from "./notification.service.js";
import { requireAuth } from "../../common/middlewares/auth.middleware.js";
import { sendSuccess } from "../../common/utils/response.js";

const router = Router();

router.get("/", requireAuth, async (req, res, next) => {
  try {
    sendSuccess(res, await notificationService.list(req.user!));
  } catch (error) {
    next(error);
  }
});

export default router;
