
import prisma from "../../prisma.js";
import { ConflictError, NotFoundError } from "../../common/errors/app-error.js";
import { EXAM_IN_USE } from "../exams/exam.service.js";
import type { CreateDepartmentInput, UpdateDepartmentInput } from "./department.schema.js";
import { IN_QUESTION_BANK } from "../questions/question.service.js";

export class DepartmentService {
  /** Archived departments are only listed for admins. */
  async list(includeArchived = false) {
    return prisma.department.findMany({
      where: includeArchived ? {} : { status: "ACTIVE" },
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        status: true,
        createdAt: true,
        _count: {
          select: {
            questions: { where: IN_QUESTION_BANK },
            resources: true,
            exams: { where: EXAM_IN_USE },
          },
        },
      },
      orderBy: { name: "asc" },
    });
  }

  async create(data: CreateDepartmentInput) {
    const existing = await prisma.department.findUnique({
      where: { code: data.code.toUpperCase() },
    });

    if (existing) {
      throw new ConflictError(`Department with code ${data.code} already exists`);
    }

    return prisma.department.create({
      data: {
        code: data.code.toUpperCase(),
        name: data.name,
        description: data.description,
        status: "ACTIVE",
      },
    });
  }

  async update(actorId: string, id: string, data: UpdateDepartmentInput) {
    const existing = await prisma.department.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundError("Department not found");
    }
    return prisma.$transaction(async (tx) => {
      const department = await tx.department.update({ where: { id }, data });
      await tx.auditLog.create({
        data: {
          actorId,
          action: "DEPARTMENT_UPDATED",
          entityType: "DEPARTMENT",
          entityId: id,
          metadata: { code: existing.code, updates: data },
        },
      });
      return department;
    });
  }
}

export const departmentService = new DepartmentService();
