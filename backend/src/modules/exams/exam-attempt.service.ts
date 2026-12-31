import { createHash } from "node:crypto";
import prisma from "../../prisma.js";
import { AttemptStatus, Prisma } from "@prisma/client";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ForbiddenError,
} from "../../common/errors/app-error.js";
import type { SaveExamAnswersInput } from "./exam.schema.js";
import { SUBMISSION_GRACE_MS } from "./exam-scoring.service.js";
import { getPlatformSettings } from "../settings/platform-settings.js";
import { assertTrialCreditCovered, takeTrialCredit } from "../entitlements/trial-credit.js";

/** Shuffled differently for each attempt, but the same every time that attempt is opened. */
const questionOrderKey = (attemptId: string, questionId: string): string =>
  createHash("sha256").update(`${attemptId}:${questionId}`).digest("hex");

/** A question picked for the attempt was deleted before the attempt could be saved. */
const isQuestionGone = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003";

/** Rolls back a start that lost the race to a simultaneous start of the same exam. */
class AttemptAlreadyStartedError extends Error {}

interface StartedAttempt {
  attemptId: string;
  examId: string;
  examTitle: string;
  title: string;
  instructions: string | null;
  durationMinutes: number;
  startedAt: Date;
  deadlineAt: Date | null;
  remainingSeconds: number;
  totalQuestions: number;
  questions: unknown[];
}

export class ExamAttemptService {
  /**
   * Student: Start a timed exam attempt (FR-EXAM-08, AC-09, AC-10)
   * Calculates and locks server-side deadlineAt. Returns sanitized questions.
   */
  async startExamAttempt(
    userId: string,
    examId: string,
    canRetry = true
  ): Promise<StartedAttempt> {
    const exam = await prisma.exam.findUnique({
      where: { id: examId },
      include: {
        questions: {
          include: {
            question: {
              include: {
                options: {
                  orderBy: { sortOrder: "asc" },
                },
              },
            },
          },
          orderBy: { sequence: "asc" },
        },
      },
    });

    if (!exam) {
      throw new NotFoundError("Exam not found");
    }

    if (exam.status !== "PUBLISHED") {
      throw new BadRequestError("Exam is not currently published");
    }

    // 1. Verify student is enrolled in the exam's department
    const enrollment = await prisma.userDepartment.findUnique({
      where: {
        userId_departmentId: {
          userId,
          departmentId: exam.departmentId,
        },
      },
    });

    if (!enrollment || enrollment.status !== "ACTIVE") {
      throw new ForbiddenError("You are not enrolled in this department");
    }

    const now = new Date();

    // 2. Check for an active IN_PROGRESS attempt that hasn't expired yet
    const existingAttempt = await prisma.examAttempt.findFirst({
      where: {
        userId,
        examId,
        status: "IN_PROGRESS",
        deadlineAt: { gt: now },
      },
    });

    // 3. A new attempt without an active pass costs one trial credit; resuming is free
    let usesTrialCredit = false;
    if (!existingAttempt) {
      const activeEntitlement = await prisma.entitlement.findFirst({
        where: {
          userId,
          status: "ACTIVE",
          OR: [{ departmentId: exam.departmentId }, { departmentId: null }],
          AND: [
            { startsAt: { lte: now } },
            { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
          ],
        },
      });

      usesTrialCredit = !activeEntitlement;
    }

    // Determine attempt
    let attempt = existingAttempt;
    let selectedQuestions: Array<{
      id: string;
      body: string;
      difficulty: any;
      marks: number;
      options: any[];
      selectedOptionId?: string | null;
    }> = [];

    if (existingAttempt) {
      // Reload questions already assigned to this in-progress attempt
      const existingAnswers = await prisma.studentAnswer.findMany({
        where: { attemptId: existingAttempt.id },
        include: {
          question: {
            include: {
              options: { orderBy: { sortOrder: "asc" } },
            },
          },
        },
      });

      if (existingAnswers.length > 0) {
        selectedQuestions = existingAnswers.map((a) => ({
          id: a.question.id,
          body: a.question.body,
          difficulty: a.question.difficulty,
          marks: Number(a.question.marks || 1),
          options: a.question.options,
          selectedOptionId: a.selectedOptionId,
        }));
      }
    }

    if (!attempt || selectedQuestions.length === 0) {
      // 1. Gather question pool from directly linked exam questions
      const currentLinks = exam.questions.filter((eq) => eq.question.status !== "ARCHIVED");
      const linkedQuestions = currentLinks.map((eq) => ({
        id: eq.question.id,
        body: eq.question.body,
        difficulty: eq.question.difficulty,
        marks: Number(eq.marks || eq.question.marks || 1),
        options: eq.question.options,
      }));

      // 2. Also gather published questions from the department / subject bank
      const bankQuestions = await prisma.question.findMany({
        where: {
          departmentId: exam.departmentId,
          status: "PUBLISHED",
        },
        include: {
          options: { orderBy: { sortOrder: "asc" } },
        },
      });

      // Merge into a deduplicated pool
      const poolMap = new Map<string, any>();
      for (const q of linkedQuestions) poolMap.set(q.id, q);
      for (const q of bankQuestions) {
        if (!poolMap.has(q.id)) {
          poolMap.set(q.id, {
            id: q.id,
            body: q.body,
            difficulty: q.difficulty,
            marks: Number(q.marks || 1),
            options: q.options,
          });
        }
      }

      const pool = Array.from(poolMap.values());

      // Randomize selection using Fisher-Yates shuffle
      for (let poolIdx = pool.length - 1; poolIdx > 0; poolIdx--) {
        const swapIdx = Math.floor(Math.random() * (poolIdx + 1));
        [pool[poolIdx], pool[swapIdx]] = [pool[swapIdx], pool[poolIdx]];
      }

      // Randomly select up to 60 questions from bank (or all if <= 60)
      const count = Math.min(60, pool.length);
      selectedQuestions = pool.slice(0, count);

      if (selectedQuestions.length === 0) {
        throw new BadRequestError("This exam has no questions yet");
      }

      if (!attempt) {
        const { freeTrialQuota } = await getPlatformSettings();
        const deadlineAt = new Date(now.getTime() + exam.durationMinutes * 60 * 1000);
        try {
          attempt = await prisma.$transaction(async (tx) => {
            if (usesTrialCredit) {
              const trial = await takeTrialCredit(tx, userId, freeTrialQuota);
              // The credit row is now locked, so a simultaneous start is visible here
              const startedElsewhere = await tx.examAttempt.findFirst({
                where: { userId, examId, status: "IN_PROGRESS", deadlineAt: { gt: now } },
                select: { id: true },
              });
              if (startedElsewhere) throw new AttemptAlreadyStartedError();
              assertTrialCreditCovered(trial);
            }

            return tx.examAttempt.create({
              data: {
                userId,
                examId: exam.id,
                startedAt: now,
                deadlineAt,
                status: "IN_PROGRESS",
                score: 0.0,
                answers: {
                  createMany: {
                    data: selectedQuestions.map((q) => ({
                      questionId: q.id,
                      selectedOptionId: null,
                      isCorrect: false,
                      awardedMarks: 0,
                    })),
                  },
                },
              },
            });
          });
        } catch (error) {
          if (error instanceof AttemptAlreadyStartedError) {
            return this.startExamAttempt(userId, examId); // Resume the other start
          }
          if (canRetry && isQuestionGone(error)) {
            return this.startExamAttempt(userId, examId, false); // Pick the questions again
          }
          throw error;
        }
      } else {
        const activeAttempt: typeof attempt = attempt;
        await prisma.studentAnswer.createMany({
          data: selectedQuestions.map((q) => ({
            attemptId: activeAttempt.id,
            questionId: q.id,
            selectedOptionId: null,
            isCorrect: false,
            awardedMarks: 0,
          })),
        });
      }
    }

    if (!attempt) {
      throw new BadRequestError("Failed to initialize exam attempt");
    }

    const deadlineTime = attempt.deadlineAt ? new Date(attempt.deadlineAt).getTime() : 0;
    const remainingSeconds = Math.max(0, Math.floor((deadlineTime - now.getTime()) / 1000));

    const attemptId = attempt.id;
    selectedQuestions.sort((a, b) =>
      questionOrderKey(attemptId, a.id) < questionOrderKey(attemptId, b.id) ? -1 : 1
    );

    // 4. SANITIZE QUESTIONS: Strip correct answer keys and explanations before submission (AC-09)
    const sanitizedQuestions = selectedQuestions.map((q, index) => ({
      sequence: index + 1,
      marks: q.marks,
      selectedOptionId: q.selectedOptionId ?? null,
      question: {
        id: q.id,
        body: q.body,
        difficulty: q.difficulty,
        options: q.options.map((opt: any) => ({
          id: opt.id,
          optionText: opt.optionText,
          sortOrder: opt.sortOrder,
        })),
      },
    }));

    return {
      attemptId: attempt.id,
      examId: exam.id,
      examTitle: exam.title,
      title: exam.title,
      instructions: exam.instructions,
      durationMinutes: exam.durationMinutes,
      startedAt: attempt.startedAt,
      deadlineAt: attempt.deadlineAt,
      remainingSeconds,
      totalQuestions: sanitizedQuestions.length,
      questions: sanitizedQuestions,
    };
  }

  /**
   * Student: Save answers while the exam is running, so they survive a closed tab.
   * Nothing is graded here, and nothing about correctness is returned.
   */
  async saveExamAnswers(userId: string, attemptId: string, data: SaveExamAnswersInput) {
    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      select: { userId: true, deadlineAt: true },
    });

    if (!attempt) {
      throw new NotFoundError("Exam attempt record not found");
    }
    if (attempt.userId !== userId) {
      throw new ForbiddenError("You are not authorized to change this exam attempt");
    }
    if (attempt.deadlineAt && Date.now() > attempt.deadlineAt.getTime() + SUBMISSION_GRACE_MS) {
      throw new ConflictError("The time for this exam is over");
    }

    const selections = new Map(data.answers.map((a) => [a.questionId, a.selectedOptionId]));

    const saved = await prisma.$transaction(
      async (tx) => {
        // Locks the attempt, so a save can never change answers that are being or have been graded
        const open = await tx.examAttempt.updateMany({
          where: { id: attemptId, status: "IN_PROGRESS" },
          data: { updatedAt: new Date() },
        });
        if (open.count === 0) {
          throw new ConflictError("This exam has already been submitted");
        }

        const rows = await tx.studentAnswer.findMany({
          where: { attemptId, questionId: { in: [...selections.keys()] } },
          select: {
            id: true,
            questionId: true,
            selectedOptionId: true,
            question: { select: { options: { select: { id: true } } } },
          },
        });

        let accepted = 0;
        for (const row of rows) {
          const selectedOptionId = selections.get(row.questionId) ?? null;
          const isValid =
            selectedOptionId === null ||
            row.question.options.some((option) => option.id === selectedOptionId);
          if (!isValid) continue;

          accepted++;
          if (row.selectedOptionId !== selectedOptionId) {
            await tx.studentAnswer.update({ where: { id: row.id }, data: { selectedOptionId } });
          }
        }
        return accepted;
      },
      { timeout: 15_000 }
    );

    return { attemptId, saved };
  }

  /**
   * Background Worker / Auto-Timeout: Automatically close and grade attempts whose deadline has passed (FR-EXAM-08)
   */
  async closeExpiredAttempts(): Promise<number> {
    const expiredAttempts = await prisma.examAttempt.findMany({
      where: {
        status: AttemptStatus.IN_PROGRESS,
        deadlineAt: { lt: new Date(Date.now() - SUBMISSION_GRACE_MS) },
      },
      select: { id: true, deadlineAt: true },
    });

    let closed = 0;
    for (const attempt of expiredAttempts) {
      const didClose = await prisma.$transaction(
        async (tx) => {
          // Skip attempts that were submitted, or closed by another sweep, in the meantime
          const claimed = await tx.examAttempt.updateMany({
            where: { id: attempt.id, status: AttemptStatus.IN_PROGRESS },
            data: {
              status: AttemptStatus.TIMED_OUT,
              submittedAt: attempt.deadlineAt || new Date(),
            },
          });
          if (claimed.count === 0) return false;

          const answers = await tx.studentAnswer.findMany({
            where: { attemptId: attempt.id, selectedOptionId: { not: null } },
            include: { question: { include: { options: true } } },
          });

          let totalScore = 0;
          for (const answer of answers) {
            const correctOption = answer.question.options.find((opt) => opt.isCorrect);
            if (!correctOption || answer.selectedOptionId !== correctOption.id) continue;

            const awardedMarks = Number(answer.question.marks || 1);
            totalScore += awardedMarks;
            await tx.studentAnswer.update({
              where: { id: answer.id },
              data: { isCorrect: true, awardedMarks },
            });
          }

          await tx.examAttempt.update({
            where: { id: attempt.id },
            data: { score: totalScore },
          });
          return true;
        },
        { timeout: 15_000 }
      );
      if (didClose) closed++;
    }

    return closed;
  }
}
