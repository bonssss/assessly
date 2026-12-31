import { Router } from "express";
import {
  listDepartmentsHandler,
  createDepartmentHandler,
  listAllDepartmentsHandler,
  updateDepartmentHandler,
} from "./department.controller.js";
import { requireAuth, requireRoles } from "../../common/middlewares/auth.middleware.js";
import { validateBody } from "../../common/middlewares/validate.middleware.js";
import { createDepartmentSchema, updateDepartmentSchema } from "./department.schema.js";
import { globalRateLimiter } from "../../common/middlewares/rate-limiter.middleware.js";

const router = Router();

router.use(globalRateLimiter);

// Public: Guests can view active departments during registration
router.get("/", listDepartmentsHandler);

const requireAdmin = [requireAuth, requireRoles("ADMIN", "SUPER_ADMIN")];

// Admin only: List every department, including archived ones
router.get("/all", requireAdmin, listAllDepartmentsHandler);

// Admin only: Create a department
router.post("/", requireAdmin, validateBody(createDepartmentSchema), createDepartmentHandler);

// Admin only: Rename, describe, archive or restore a department
router.patch("/:id", requireAdmin, validateBody(updateDepartmentSchema), updateDepartmentHandler);

export default router;
