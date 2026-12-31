import prisma from "../../prisma.js";
import {
  questionFlag,
  readiness,
  reviewStates,
  studyActivity,
  topicMastery,
  type AnswerRecord,
  type OptionPicks,
} from "./study-insights.js";

/** Newest answers used, so a very active student cannot make the page slow. */
const MAX_ANSWERS = 5000;
const REVIEW_BATCH = 10;
const GENERAL_TOPIC = "General";
const FINISHED = { status: { in: ["COMPLETED", "TIMED_OUT"] } } as {
  status: { in: Array<"COMPLETED" | "TIMED_OUT"> };
};

const topicName = (topic: string | null): string => topic?.trim() || GENERAL_TOPIC;

export class InsightsService {
  private async enrolledDepartments(userId: string) {
    const enrollments = await prisma.userDepartment.findMany({
      where: { userId, status: "ACTIVE" },
      select: { department: { select: { id: true, name: true, code: true } } },
    });
    return enrollments.map((enrollment) => enrollment.department);
  }

  /** Finished answers in time order. Skipped questions are included with `skipped`. */
  private async loadAnswers(userId: string) {
    const rows = await prisma.studentAnswer.findMany({
      where: { attempt: { userId, ...FINISHED } },
      select: {
        questionId: true,
        isCorrect: true,
        selectedOptionId: true,
        awardedMarks: true,
        attemptId: true,
        attempt: { select: { examId: true, startedAt: true, submittedAt: true } },
        question: { select: { departmentId: true, topic: true, marks: true } },
      },
      orderBy: { attempt: { startedAt: "desc" } },
      take: MAX_ANSWERS,
    });
    return rows
      .map((row) => ({
        ...row,
        at: row.attempt.submittedAt ?? row.attempt.startedAt,
        skipped: row.selectedOptionId === null,
      }))
      .sort((a, b) => a.at.getTime() - b.at.getTime());
  }

  /** Student: readiness per department, topic mastery, streak and totals */
  async getStudyInsights(userId: string, now = new Date()) {
    const departments = await this.enrolledDepartments(userId);
    const [answers, bank] = await Promise.all([
      this.loadAnswers(userId),
      prisma.question.groupBy({
        by: ["departmentId", "topic"],
        where: {
          status: "PUBLISHED",
          departmentId: { in: departments.map((department) => department.id) },
        },
        _count: { _all: true },
      }),
    ]);
    const answered = answers.filter((answer) => !answer.skipped);
    const reviews = await this.activeReviews(answered, departments.map((d) => d.id));

    return {
      departments: departments.map((department) => {
        const topicCounts = new Map<string, number>();
        for (const group of bank) {
          if (group.departmentId !== department.id) continue;
          const name = topicName(group.topic);
          topicCounts.set(name, (topicCounts.get(name) ?? 0) + group._count._all);
        }
        const byTopic = new Map<string, AnswerRecord[]>();
        for (const answer of answered) {
          if (answer.question.departmentId !== department.id) continue;
          const name = topicName(answer.question.topic);
          byTopic.set(name, [...(byTopic.get(name) ?? []), answer]);
        }
        const topics = [...topicCounts]
          .map(([topic, count]) => topicMastery(topic, count, byTopic.get(topic) ?? [], now))
          .sort((a, b) => a.topic.localeCompare(b.topic));

        return {
          department,
          readiness: readiness(topics, this.recentExamPercentages(answers, department.id)),
          topics,
        };
      }),
      activity: studyActivity(answered.map((answer) => answer.at), now),
      totals: {
        answered: answered.length,
        correct: answered.filter((answer) => answer.isCorrect).length,
        examsTaken: new Set(
          answers.filter((answer) => answer.attempt.examId).map((answer) => answer.attemptId)
        ).size,
        mistakesMastered: reviews.filter((review) => review.mastered).length,
        reviewsDue: reviews.filter((review) => !review.mastered && review.dueAt <= now).length,
      },
    };
  }

  /** Newest first */
  private recentExamPercentages(
    answers: Awaited<ReturnType<InsightsService["loadAnswers"]>>,
    departmentId: string
  ): number[] {
    const exams = new Map<string, { score: number; max: number }>();
    for (const answer of answers) {
      if (!answer.attempt.examId || answer.question.departmentId !== departmentId) continue;
      const exam = exams.get(answer.attemptId) ?? { score: 0, max: 0 };
      exam.score += Number(answer.awardedMarks);
      exam.max += Number(answer.question.marks);
      exams.set(answer.attemptId, exam);
    }
    return [...exams.values()]
      .reverse()
      .map(({ score, max }) => (max > 0 ? (score / max) * 100 : 0));
  }

  /** Leaves out questions that were deleted, replaced or belong to a department the student left. */
  private async activeReviews(answered: AnswerRecord[], departmentIds: string[]) {
    const states = reviewStates(answered);
    if (states.length === 0) return [];
    const available = await prisma.question.findMany({
      where: {
        id: { in: states.map((state) => state.questionId) },
        status: "PUBLISHED",
        departmentId: { in: departmentIds },
      },
      select: { id: true },
    });
    const ids = new Set(available.map((question) => question.id));
    return states.filter((state) => ids.has(state.questionId));
  }

  /** Student: questions answered wrong before that are due again, without their answers */
  async getMistakes(userId: string, now = new Date()) {
    const departments = await this.enrolledDepartments(userId);
    const answers = (await this.loadAnswers(userId)).filter((answer) => !answer.skipped);
    const reviews = await this.activeReviews(answers, departments.map((d) => d.id));

    const waiting = reviews
      .filter((review) => !review.mastered)
      .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
    const due = waiting.filter((review) => review.dueAt <= now);
    const upcoming = waiting.filter((review) => review.dueAt > now);
    const batch = due.slice(0, REVIEW_BATCH);

    const questions = await prisma.question.findMany({
      where: { id: { in: batch.map((review) => review.questionId) } },
      select: {
        id: true,
        departmentId: true,
        topic: true,
        body: true,
        difficulty: true,
        // isCorrect and explanation stay out until the student answers
        options: {
          select: { id: true, optionText: true, sortOrder: true },
          orderBy: { sortOrder: "asc" },
        },
        department: { select: { id: true, name: true, code: true } },
      },
    });
    const byId = new Map(questions.map((question) => [question.id, question]));

    return {
      dueCount: due.length,
      upcomingCount: upcoming.length,
      masteredCount: reviews.length - waiting.length,
      nextDueAt: upcoming[0]?.dueAt ?? null,
      questions: batch.flatMap((review) => {
        const question = byId.get(review.questionId);
        return question ? [{ ...question, correctReviews: review.correctReviews }] : [];
      }),
    };
  }

  /** Admin: how students answer each question, with likely problems first */
  async getQuestionQuality() {
    const picks = await prisma.studentAnswer.groupBy({
      by: ["questionId", "selectedOptionId"],
      where: {
        selectedOptionId: { not: null },
        attempt: FINISHED,
        question: { status: "PUBLISHED" },
      },
      _count: { _all: true },
    });
    const pickCount = new Map(picks.map((pick) => [pick.selectedOptionId, pick._count._all]));

    const questions = await prisma.question.findMany({
      where: { id: { in: [...new Set(picks.map((pick) => pick.questionId))] } },
      select: {
        id: true,
        body: true,
        topic: true,
        difficulty: true,
        department: { select: { name: true, code: true } },
        options: {
          select: { id: true, optionText: true, isCorrect: true },
          orderBy: { sortOrder: "asc" },
        },
      },
    });

    return questions
      .map(({ options, ...question }) => {
        const optionPicks: OptionPicks[] = options.map((option) => ({
          optionText: option.optionText,
          isCorrect: option.isCorrect,
          picks: pickCount.get(option.id) ?? 0,
        }));
        const answers = optionPicks.reduce((sum, option) => sum + option.picks, 0);
        const correct = optionPicks.find((option) => option.isCorrect)?.picks ?? 0;
        return {
          ...question,
          answers,
          correctRate: answers > 0 ? Math.round((correct / answers) * 100) : 0,
          flag: questionFlag(optionPicks),
          options: optionPicks,
        };
      })
      .sort((a, b) => Number(Boolean(b.flag)) - Number(Boolean(a.flag)) || a.correctRate - b.correctRate);
  }
}

export const insightsService = new InsightsService();
