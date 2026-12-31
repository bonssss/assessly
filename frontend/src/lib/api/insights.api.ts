import { request } from "./client";

export interface DepartmentRef {
  id: string;
  name: string;
  code: string;
}

export interface TopicMastery {
  topic: string;
  questionCount: number;
  answered: number;
  mastery: number;
  level: "new" | "weak" | "improving" | "strong";
}

export interface DepartmentInsights {
  department: DepartmentRef;
  readiness: {
    score: number | null;
    topicScore: number;
    examScore: number | null;
    answersNeeded: number;
  };
  topics: TopicMastery[];
}

export interface StudyInsights {
  departments: DepartmentInsights[];
  activity: {
    currentStreak: number;
    longestStreak: number;
    answeredToday: number;
    days: Array<{ date: string; count: number }>;
  };
  totals: {
    answered: number;
    correct: number;
    examsTaken: number;
    mistakesMastered: number;
    reviewsDue: number;
  };
}

export interface PracticeQuestionData {
  id: string;
  departmentId: string;
  topic: string | null;
  body: string;
  difficulty: string;
  options: Array<{ id: string; optionText: string }>;
}

export interface Mistakes {
  dueCount: number;
  upcomingCount: number;
  masteredCount: number;
  nextDueAt: string | null;
  questions: Array<PracticeQuestionData & { correctReviews: number }>;
}

export interface QuestionQuality {
  id: string;
  body: string;
  topic: string | null;
  difficulty: string;
  department: { name: string; code: string };
  answers: number;
  correctRate: number;
  flag: "CHECK_ANSWER_KEY" | "VERY_HARD" | "VERY_EASY" | null;
  options: Array<{ optionText: string; isCorrect: boolean; picks: number }>;
}

export const insightsApi = {
  getStudyInsights(): Promise<StudyInsights> {
    return request("/insights/me");
  },

  getMistakes(): Promise<Mistakes> {
    return request("/insights/mistakes");
  },

  getQuestionQuality(): Promise<QuestionQuality[]> {
    return request("/insights/questions");
  },
};
