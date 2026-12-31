import prisma from "../../prisma.js";
import {
  NotFoundError,
  ForbiddenError,
  ConflictError,
} from "../../common/errors/app-error.js";
import { getPlatformSettings } from "../settings/platform-settings.js";
import type { SubmitExamAttemptInput } from "./exam.schema.js";

/** Allowance for network delay after the deadline. */
export const SUBMISSION_GRACE_MS = 30 * 1000;

export class ExamScoringService {
  /**
   * Student: Submit complete exam attempt for server-side scoring (FR-EXAM-07..09, AC-10)
   */
  async submitExamAttempt(
    userId: string,
    attemptId: string,
    data: SubmitExamAttemptInput
  ) {
    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      include: {
        exam: {
          include: {
            questions: {
              include: {
                question: {
                  include: { options: true },
                },
              },
            },
          },
        },
      },
    });

    if (!attempt) {
      throw new NotFoundError("Exam attempt record not found");
    }

    if (attempt.userId !== userId) {
      throw new ForbiddenError("You are not authorized to submit this exam attempt");
    }

    // Prevent double submission (FR-EXAM-12)
    if (attempt.status !== "IN_PROGRESS") {
      throw new ConflictError(
        `Exam attempt has already been submitted or completed (Status: ${attempt.status})`
      );
    }

    const exam = attempt.exam;
    if (!exam) {
      throw new NotFoundError("Associated exam configuration not found");
    }

    const now = new Date();
    let isTimedOut = false;

    // Server-Side Timer Enforcement with 30-second grace buffer for network latency (FR-EXAM-08)
    if (attempt.deadlineAt) {
      if (now.getTime() > new Date(attempt.deadlineAt).getTime() + SUBMISSION_GRACE_MS) {
        isTimedOut = true;
      }
    }

    const { passMarkPercentage } = await getPlatformSettings();
    const finalStatus = isTimedOut ? "TIMED_OUT" : "COMPLETED";

    const { totalScore, maxPossibleScore, reviewQuestions } = await prisma.$transaction(
      async (tx) => {
        // Claiming the attempt first keeps out simultaneous submissions, saves and the timeout sweep
        const claimed = await tx.examAttempt.updateMany({
          where: { id: attempt.id, status: "IN_PROGRESS" },
          data: { status: finalStatus, submittedAt: now },
        });
        if (claimed.count === 0) {
          throw new ConflictError("Exam attempt has already been submitted or completed");
        }

        const savedAnswers = await tx.studentAnswer.findMany({
          where: { attemptId: attempt.id },
          include: {
            question: {
              include: { options: { orderBy: { sortOrder: "asc" } } },
            },
          },
        });

        const questionsToGrade =
          savedAnswers.length > 0
            ? savedAnswers.map((a) => ({
                question: a.question,
                marks: Number(a.question.marks || 1),
                savedOptionId: a.selectedOptionId,
              }))
            : exam.questions.map((eq) => ({
                question: eq.question,
                marks: Number(eq.marks || 1),
                savedOptionId: null,
              }));

        // After the deadline only answers saved in time count, not what is sent now (FR-EXAM-08)
        const submitted = new Map(
          (isTimedOut ? [] : data.answers).map((a) => [a.questionId, a.selectedOptionId])
        );

        // Grade on the server using stored answer keys (FR-EXAM-07)
        let score = 0;
        let maxScore = 0;
        const answersToPersist: Array<{
          attemptId: string;
          questionId: string;
          selectedOptionId: string | null;
          isCorrect: boolean;
          awardedMarks: number;
        }> = [];
        const review: any[] = [];

        for (const { question, marks, savedOptionId } of questionsToGrade) {
          maxScore += marks;

          // A question left out of the submission keeps its saved answer; null clears it
          const submittedOptionId = submitted.get(question.id);
          const chosenId = submittedOptionId === undefined ? savedOptionId : submittedOptionId;
          // Ignore options that do not belong to the question, or no longer exist
          const selectedOptionId = question.options.some((opt) => opt.id === chosenId)
            ? chosenId
            : null;

          const correctOption = question.options.find((opt) => opt.isCorrect);
          const isCorrect = Boolean(correctOption && selectedOptionId === correctOption.id);
          const awardedMarks = isCorrect ? marks : 0;
          score += awardedMarks;

          answersToPersist.push({
            attemptId: attempt.id,
            questionId: question.id,
            selectedOptionId,
            isCorrect,
            awardedMarks,
          });

          // Prepare feedback data including explanation for each question
          review.push({
            questionId: question.id,
            body: question.body,
            selectedOptionId,
            correctOptionId: correctOption?.id ?? null,
            isCorrect,
            awardedMarks,
            maxMarks: marks,
            explanation: question.explanation,
            options: question.options.map((opt) => ({
              id: opt.id,
              optionText: opt.optionText,
              isCorrect: opt.isCorrect,
            })),
          });
        }

        await tx.studentAnswer.deleteMany({ where: { attemptId: attempt.id } });
        await tx.studentAnswer.createMany({ data: answersToPersist });
        await tx.examAttempt.update({ where: { id: attempt.id }, data: { score } });

        return { totalScore: score, maxPossibleScore: maxScore, reviewQuestions: review };
      },
      { timeout: 15_000 }
    );

    const percentage =
      maxPossibleScore > 0
        ? Math.round((totalScore / maxPossibleScore) * 100 * 10) / 10
        : 0;

    // 3. Apply exam Feedback Policy (FR-EXAM-11)
    const showReview =
      exam.feedbackPolicy === "IMMEDIATE" ||
      exam.feedbackPolicy === "AFTER_SUBMISSION";

    return {
      attemptId: attempt.id,
      examId: exam.id,
      title: exam.title,
      status: finalStatus,
      score: totalScore,
      obtainedMarks: totalScore,
      totalMarks: maxPossibleScore,
      maxPossibleScore,
      totalQuestions: reviewQuestions.length,
      correctAnswers: reviewQuestions.filter((r) => r.isCorrect).length,
      percentage,
      passMarkPercentage,
      submittedAt: now,
      feedbackPolicy: exam.feedbackPolicy,
      review: showReview ? reviewQuestions : null,
      results: showReview ? reviewQuestions : null,
    };
  }

  /**
   * View attempt results & review
   */
  async getAttemptResults(userId: string, userRole: string, attemptId: string) {
    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      include: {
        exam: {
          include: {
            questions: {
              include: {
                question: {
                  include: { options: true },
                },
              },
            },
          },
        },
        answers: true,
      },
    });

    if (!attempt) {
      throw new NotFoundError("Attempt not found");
    }

    const isAdmin = userRole === "ADMIN" || userRole === "SUPER_ADMIN";
    if (!isAdmin && attempt.userId !== userId) {
      throw new ForbiddenError("You are not authorized to view this attempt result");
    }

    // Results contain the answer key, so students get nothing until they have submitted (AC-09)
    if (!isAdmin && attempt.status === "IN_PROGRESS") {
      throw new ConflictError("Results are available only after the exam has been submitted");
    }

    const { passMarkPercentage } = await getPlatformSettings();
    const exam = attempt.exam;
    // Apply the same feedback policy as on submission (FR-EXAM-11)
    const showReview = isAdmin || exam?.feedbackPolicy !== "AFTER_EXAM_CLOSES";
    let maxPossibleScore = 0;
    const review: any[] = [];

    const attemptAnswers = await prisma.studentAnswer.findMany({
      where: { attemptId: attempt.id },
      include: {
        question: {
          include: { options: { orderBy: { sortOrder: "asc" } } },
        },
      },
    });

    let questionsToReview: Array<{
      question: any;
      maxMarks: number;
      selectedOptionId: string | null;
      awardedMarks: number;
      isCorrect: boolean;
    }> = [];

    if (attemptAnswers.length > 0) {
      questionsToReview = attemptAnswers.map((a) => ({
        question: a.question,
        maxMarks: Number(a.question.marks || 1),
        selectedOptionId: a.selectedOptionId,
        awardedMarks: Number(a.awardedMarks || 0),
        isCorrect: a.isCorrect,
      }));
    } else if (exam?.questions) {
      questionsToReview = exam.questions.map((eq) => {
        const ans = attempt.answers.find((a) => a.questionId === eq.question.id);
        return {
          question: eq.question,
          maxMarks: Number(eq.marks || 1),
          selectedOptionId: ans?.selectedOptionId ?? null,
          awardedMarks: ans ? Number(ans.awardedMarks) : 0,
          isCorrect: ans?.isCorrect ?? false,
        };
      });
    }

    for (const item of questionsToReview) {
      const currentQuestion = item.question;
      maxPossibleScore += item.maxMarks;
      const correctOption = currentQuestion.options.find((opt: any) => opt.isCorrect);

      review.push({
        questionId: currentQuestion.id,
        body: currentQuestion.body,
        selectedOptionId: item.selectedOptionId,
        correctOptionId: correctOption?.id ?? null,
        isCorrect: item.isCorrect,
        awardedMarks: item.awardedMarks,
        maxMarks: item.maxMarks,
        explanation: currentQuestion.explanation,
        options: currentQuestion.options.map((opt: any) => ({
          id: opt.id,
          optionText: opt.optionText,
          isCorrect: opt.isCorrect,
        })),
      });
    }

    const score = Number(attempt.score);
    const percentage =
      maxPossibleScore > 0
        ? Math.round((score / maxPossibleScore) * 100 * 10) / 10
        : 0;

    return {
      attemptId: attempt.id,
      examId: attempt.examId,
      examTitle: exam?.title ?? "Practice Session",
      status: attempt.status,
      score,
      obtainedMarks: score,
      totalMarks: maxPossibleScore,
      maxPossibleScore,
      totalQuestions: questionsToReview.length,
      correctAnswers: review.filter((r) => r.isCorrect).length,
      percentage,
      passMarkPercentage,
      startedAt: attempt.startedAt,
      submittedAt: attempt.submittedAt,
      review: showReview ? review : null,
      results: showReview ? review : null,
    };
  }
}

