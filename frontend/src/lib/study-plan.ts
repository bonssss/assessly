import type { StudyInsights, TopicMastery } from "./api/insights.api";

export const DAILY_GOAL = 10;

export interface PlanStep {
  id: string;
  title: string;
  detail: string;
  to: "/mistakes" | "/practice" | "/exams";
  search?: { departmentId: string; topic: string };
}

const LEVEL_ORDER = { weak: 0, new: 1, improving: 2, strong: 3 } as const;

/** The topic where practice helps most: weak ones first, then ones not tried yet. */
export function focusTopic(
  insights: StudyInsights,
): { departmentId: string; topic: TopicMastery } | null {
  const candidates = insights.departments.flatMap(({ department, topics }) =>
    topics
      .filter((topic) => topic.level !== "strong")
      .map((topic) => ({ departmentId: department.id, topic })),
  );
  candidates.sort(
    (a, b) =>
      LEVEL_ORDER[a.topic.level] - LEVEL_ORDER[b.topic.level] ||
      a.topic.mastery - b.topic.mastery ||
      b.topic.questionCount - a.topic.questionCount,
  );
  return candidates[0] ?? null;
}

export function studyPlan(insights: StudyInsights): PlanStep[] {
  const steps: PlanStep[] = [];
  const { reviewsDue } = insights.totals;
  if (reviewsDue > 0) {
    steps.push({
      id: "mistakes",
      title: `Review ${reviewsDue} ${reviewsDue === 1 ? "mistake" : "mistakes"}`,
      detail: "These questions are due again today.",
      to: "/mistakes",
    });
  }

  const focus = focusTopic(insights);
  if (focus) {
    steps.push({
      id: "topic",
      title: `Practise ${focus.topic.topic}`,
      detail:
        focus.topic.level === "new"
          ? "You have barely tried this topic yet."
          : `Your mastery is ${focus.topic.mastery}%.`,
      to: "/practice",
      search: { departmentId: focus.departmentId, topic: focus.topic.topic },
    });
  }

  const untested = insights.departments.find(
    ({ readiness, topics }) => readiness.examScore === null && topics.length > 0,
  );
  if (untested) {
    steps.push({
      id: "exam",
      title: "Take your first mock exam",
      detail: `Exams make up 40% of your ${untested.department.name} readiness score.`,
      to: "/exams",
    });
  }
  return steps;
}

export interface Achievement {
  id: string;
  title: string;
  detail: string;
  current: number;
  goal: number;
}

export function achievements({ activity, totals, departments }: StudyInsights): Achievement[] {
  const bestReadiness = Math.max(0, ...departments.map((d) => d.readiness.score ?? 0));
  return [
    {
      id: "first",
      title: "First step",
      detail: "Answer a question",
      current: totals.answered,
      goal: 1,
    },
    {
      id: "exam",
      title: "Exam taker",
      detail: "Finish a mock exam",
      current: totals.examsTaken,
      goal: 1,
    },
    {
      id: "hundred",
      title: "Century",
      detail: "Answer 100 questions",
      current: totals.answered,
      goal: 100,
    },
    {
      id: "week",
      title: "On a roll",
      detail: "Study 7 days in a row",
      current: activity.longestStreak,
      goal: 7,
    },
    {
      id: "mistakes",
      title: "Lesson learned",
      detail: "Master 10 mistakes",
      current: totals.mistakesMastered,
      goal: 10,
    },
    {
      id: "ready",
      title: "Exam ready",
      detail: "Reach 80% readiness",
      current: bestReadiness,
      goal: 80,
    },
  ];
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from today until a yyyy-mm-dd date in this browser's time zone. */
export function daysUntil(date: string, now = new Date()): number | null {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) return null;
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((Date.UTC(year, month - 1, day) - today) / DAY_MS);
}
