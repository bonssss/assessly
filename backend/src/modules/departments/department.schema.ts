import { z } from "zod";

const name = z.string().trim().min(2, "Department name is required").max(200);
const description = z.string().trim().max(2000);

export const createDepartmentSchema = z.object({
  code: z.string().trim().min(2, "Department code is required").max(30),
  name,
  description: description.optional(),
});

export const updateDepartmentSchema = z.object({
  name: name.optional(),
  description: description.optional(),
  status: z.enum(["ACTIVE", "ARCHIVED"]).optional(),
});

export type CreateDepartmentInput = z.infer<typeof createDepartmentSchema>;
export type UpdateDepartmentInput = z.infer<typeof updateDepartmentSchema>;
