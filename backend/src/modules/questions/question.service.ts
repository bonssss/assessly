import type { Prisma, Question, QuestionOption } from "@prisma/client";
import prisma from "../../prisma.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ForbiddenError,
  PaywallError,
} from "../../common/errors/app-error.js";
import type {
  CreateQuestionInput,
  UpdateQuestionInput,
  SubmitAnswerInput,
  ListQuestionsQuery,
  BulkImportInput,
} from "./question.schema.js";

import { practiceSessionService } from "./practice-session.service.js";

/** Archived questions stay only for past results, so counts of the question bank leave them out. */
export const IN_QUESTION_BANK = { status: { not: "ARCHIVED" } } as const;

type QuestionWithOptions = Question & { options: QuestionOption[] };

/** Whether an edit changes what a student is asked or how it is graded. */
function changesExamContent(question: QuestionWithOptions, data: UpdateQuestionInput): boolean {
  if (data.body !== undefined && data.body !== question.body) return true;
  if (data.marks !== undefined && data.marks !== Number(question.marks)) return true;
  return data.options !== undefined && changesOptions(question, data.options);
}

function changesOptions(
  question: QuestionWithOptions,
  options: NonNullable<UpdateQuestionInput["options"]>
): boolean {
  const inOrder = (list: Array<{ optionText: string; isCorrect: boolean; sortOrder: number }>) =>
    JSON.stringify(
      [...list]
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((opt) => [opt.optionText, opt.isCorrect])
    );
  return (
    inOrder(question.options) !==
    inOrder(options.map((opt, index) => ({ ...opt, sortOrder: opt.sortOrder ?? index })))
  );
}

function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [result[index], result[other]] = [result[other]!, result[index]!];
  }
  return result;
}

export class QuestionService {
  constructor(
    private readonly practiceService = practiceSessionService
  ) {}

  /**
   * Admin: Create a question with answer options
   */
  async createQuestion(data: CreateQuestionInput) {
    const { departmentId, body, topic, difficulty, marks, explanation, status, options } = data;

    // Verify department exists
    const dept = await prisma.department.findUnique({
      where: { id: departmentId },
    });
    if (!dept) {
      throw new NotFoundError("Department not found");
    }

    return prisma.question.create({
      data: {
        departmentId,
        body,
        topic,
        difficulty,
        marks,
        explanation,
        status,
        options: {
          create: options.map((opt, index) => ({
            optionText: opt.optionText,
            isCorrect: opt.isCorrect,
            sortOrder: opt.sortOrder ?? index,
          })),
        },
      },
      include: {
        options: true,
        department: {
          select: { id: true, name: true, code: true },
        },
      },
    });
  }

  /**
   * Admin: Bulk import questions into a department
   */
  async bulkImportQuestions(data: BulkImportInput) {
    const { departmentId, questions } = data;

    const dept = await prisma.department.findUnique({
      where: { id: departmentId },
    });
    if (!dept) {
      throw new NotFoundError("Department not found");
    }

    const createdQuestions = await prisma.$transaction(async (tx) => {
      const results = [];
      for (const q of questions) {
        const created = await tx.question.create({
          data: {
            departmentId,
            body: q.body,
            topic: q.topic || "General",
            difficulty: q.difficulty || "MEDIUM",
            marks: q.marks || 1.0,
            explanation: q.explanation || null,
            status: q.status || "PUBLISHED",
            options: {
              create: q.options.map((opt, idx) => ({
                optionText: opt.optionText,
                isCorrect: opt.isCorrect,
                sortOrder: opt.sortOrder ?? idx,
              })),
            },
          },
          include: { options: true },
        });
        results.push(created);
      }
      return results;
    });

    return {
      success: true,
      departmentId,
      departmentName: dept.name,
      importedCount: createdQuestions.length,
      questions: createdQuestions,
    };
  }

  /**
   * Loads a question for changing, and whether any exam or practice attempt includes it.
   * The lock makes a simultaneous exam start finish first, so its attempt is counted.
   */
  private async lockQuestion(tx: Prisma.TransactionClient, id: string) {
    await tx.$queryRaw`SELECT id FROM questions WHERE id = ${id} FOR UPDATE`;
    const question = await tx.question.findUnique({
      where: { id },
      include: { options: true },
    });
    if (!question) {
      throw new NotFoundError("Question not found");
    }
    const uses = await tx.studentAnswer.count({ where: { questionId: id } });
    return { question, isUsed: uses > 0 };
  }

  /**
   * Admin: Delete question. One that students have been given is archived instead and taken
   * out of exams, because deleting it would remove their answers and change their results.
   */
  async deleteQuestion(id: string): Promise<{ archived: boolean }> {
    return prisma.$transaction(async (tx) => {
      const { isUsed } = await this.lockQuestion(tx, id);
      if (!isUsed) {
        await tx.question.delete({ where: { id } });
        return { archived: false };
      }

      await tx.examQuestion.deleteMany({ where: { questionId: id } });
      await tx.question.update({ where: { id }, data: { status: "ARCHIVED" } });
      return { archived: true };
    });
  }

  /**
   * Admin: Update question details and options. If students have been given the question and
   * the edit changes its content, the old version is archived for their results and a new
   * version, with a new id, takes its place in the question bank and in exams.
   */
  async updateQuestion(id: string, data: UpdateQuestionInput) {
    const include = {
      options: true,
      department: { select: { id: true, name: true, code: true } },
    } as const;
    const { options, ...fields } = data;

    return prisma.$transaction(async (tx) => {
      const { question, isUsed } = await this.lockQuestion(tx, id);

      if (isUsed && changesExamContent(question, data)) {
        const status = data.status ?? question.status;
        if (question.status === "ARCHIVED" && status === "ARCHIVED") {
          throw new ConflictError(
            "This version is archived because students have answered it. Edit the current version instead."
          );
        }

        const next = await tx.question.create({
          data: {
            departmentId: question.departmentId,
            type: question.type,
            topic: question.topic,
            body: question.body,
            difficulty: question.difficulty,
            marks: question.marks,
            explanation: question.explanation,
            ...fields,
            status,
            version: question.version + 1,
            options: {
              create: (options ?? question.options).map((opt, index) => ({
                optionText: opt.optionText,
                isCorrect: opt.isCorrect,
                sortOrder: opt.sortOrder ?? index,
              })),
            },
          },
          include,
        });
        await tx.examQuestion.updateMany({
          where: { questionId: id },
          data: { questionId: next.id },
        });
        await tx.question.update({ where: { id }, data: { status: "ARCHIVED" } });
        return next;
      }

      if (options && changesOptions(question, options)) {
        await tx.questionOption.deleteMany({
          where: { questionId: id },
        });

        await tx.questionOption.createMany({
          data: options.map((opt, index) => ({
            questionId: id,
            optionText: opt.optionText,
            isCorrect: opt.isCorrect,
            sortOrder: opt.sortOrder ?? index,
          })),
        });
      }

      return tx.question.update({
        where: { id },
        data: { ...fields, version: { increment: 1 } },
        include,
      });
    });
  }

  /**
   * Admin: List questions with full administrative visibility
   */
  async listQuestionsForAdmin(query: ListQuestionsQuery) {
    const { departmentId, topic, difficulty, status, search, page, limit } = query;
    const skip = (page - 1) * limit;

    const where: any = {};
    if (departmentId) where.departmentId = departmentId;
    if (topic) where.topic = { contains: topic, mode: "insensitive" };
    if (difficulty) where.difficulty = difficulty;
    where.status = status ?? IN_QUESTION_BANK.status;
    if (search) {
      where.body = { contains: search, mode: "insensitive" };
    }

    const [total, questions] = await Promise.all([
      prisma.question.count({ where }),
      prisma.question.findMany({
        where,
        skip,
        take: limit,
        include: {
          options: {
            orderBy: { sortOrder: "asc" },
          },
          department: {
            select: { id: true, name: true, code: true },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    return {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      questions,
    };
  }

  private async pickRandomIds(where: Prisma.QuestionWhereInput, limit: number): Promise<string[]> {
    const matching = await prisma.question.findMany({ where, select: { id: true } });
    return shuffle(matching.map((question) => question.id)).slice(0, limit);
  }

  /**
   * Student: List published questions filtered by enrolled department.
   * Strips correct answers (isCorrect) and explanations for exam integrity (AC-09).
   */
  async listQuestionsForStudent(userId: string, query: ListQuestionsQuery) {
    const { departmentId, topic, difficulty, search, page, limit } = query;
    const skip = (page - 1) * limit;

    // 1. Get student's active department enrollments
    const enrollments = await prisma.userDepartment.findMany({
      where: { userId, status: "ACTIVE" },
      select: { departmentId: true },
    });

    const enrolledDeptIds = enrollments.map((e) => e.departmentId);

    if (enrolledDeptIds.length === 0) {
      return {
        total: 0,
        page,
        limit,
        totalPages: 0,
        questions: [],
      };
    }

    // 2. Validate department query parameter if provided
    if (departmentId && !enrolledDeptIds.includes(departmentId)) {
      throw new ForbiddenError("You are not enrolled in the requested department");
    }

    const where: any = {
      status: "PUBLISHED",
      departmentId: departmentId ? departmentId : { in: enrolledDeptIds },
    };

    // Questions without a topic are shown to students as "General"
    if (topic === "General") where.OR = [{ topic: null }, { topic: "" }, { topic }];
    else if (topic) where.topic = { contains: topic, mode: "insensitive" };
    if (difficulty) where.difficulty = difficulty;
    if (search) {
      where.body = { contains: search, mode: "insensitive" };
    }

    // Random sets are drawn from every matching question, not just the newest ones
    const randomIds = query.random ? await this.pickRandomIds(where, limit) : null;

    const [total, questions] = await Promise.all([
      prisma.question.count({ where }),
      prisma.question.findMany({
        where: randomIds ? { id: { in: randomIds } } : where,
        skip: randomIds ? 0 : skip,
        take: limit,
        select: {
          id: true,
          departmentId: true,
          topic: true,
          type: true,
          body: true,
          difficulty: true,
          marks: true,
          // explanation is omitted for security before submission
          options: {
            select: {
              id: true,
              optionText: true,
              sortOrder: true,
              // isCorrect is omitted for security before submission
            },
            orderBy: { sortOrder: "asc" },
          },
          department: {
            select: { id: true, name: true, code: true },
          },
        },
        orderBy: randomIds ? undefined : { createdAt: "desc" },
      }),
    ]);

    return {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      questions: randomIds ? shuffle(questions) : questions,
    };
  }

  /**
   * Student: Submit practice answer, verify trial quota / entitlement, score, and return feedback.
   */
  async submitPracticeAnswer(
    userId: string,
    questionId: string,
    input: SubmitAnswerInput
  ) {
    return this.practiceService.submitPracticeAnswer(userId, questionId, input);
  }
}

export const questionService = new QuestionService();

