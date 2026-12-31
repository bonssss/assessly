import { request } from "./client";
import { MAX_PAGE_SIZE, listAll } from "./list-all";

export interface ExamResult {
  attemptId: string;
  examTitle?: string;
  submittedAt?: string | null;
  status: string;
  totalQuestions: number;
  correctAnswers: number;
  obtainedMarks: number;
  totalMarks: number;
  percentage: number;
  passMarkPercentage: number;
  results?: any[];
}

export const examsApi = {
  async list(params?: { departmentId?: string; page?: number; limit?: number }): Promise<{
    total: number;
    exams: any[];
  }> {
    const search = new URLSearchParams();
    if (params?.departmentId) search.set("departmentId", params.departmentId);
    if (params?.page) search.set("page", String(params.page));
    if (params?.limit) search.set("limit", String(params.limit));
    const queryStr = search.toString();
    return request(`/exams${queryStr ? `?${queryStr}` : ""}`);
  },

  /** Every exam the user may see. */
  listAll(): Promise<any[]> {
    return listAll(async (page) => {
      const { exams, total } = await examsApi.list({ page, limit: MAX_PAGE_SIZE });
      return { items: exams, total };
    });
  },

  async update(id: string, data: Record<string, unknown>): Promise<any> {
    return request(`/exams/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  async create(data: {
    departmentId: string;
    title: string;
    instructions?: string;
    durationMinutes: number;
    feedbackPolicy?: string;
    status?: string;
    questionIds: string[];
  }): Promise<any> {
    return request("/exams", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async delete(id: string): Promise<{ message: string; archived: boolean }> {
    return request(`/exams/${id}`, {
      method: "DELETE",
    });
  },

  async start(examId: string): Promise<{
    attemptId: string;
    examTitle: string;
    durationMinutes: number;
    deadlineAt: string;
    remainingSeconds: number;
    questions: Array<{
      sequence: number;
      marks: number;
      selectedOptionId?: string | null;
      question: {
        id: string;
        body: string;
        difficulty: string;
        options: Array<{ id: string; optionText: string; sortOrder: number }>;
      };
    }>;
  }> {
    return request(`/exams/${examId}/start`, {
      method: "POST",
    });
  },

  /** `leaving` lets the browser finish the request after the page has closed. */
  async saveAnswers(
    attemptId: string,
    answers: Array<{ questionId: string; selectedOptionId: string }>,
    leaving = false,
  ): Promise<{ attemptId: string; saved: number }> {
    return request(`/exams/attempts/${attemptId}/answers`, {
      method: "PUT",
      body: JSON.stringify({ answers }),
      keepalive: leaving,
    });
  },

  async getResults(attemptId: string): Promise<ExamResult> {
    return request(`/exams/attempts/${attemptId}`);
  },

  async submitAttempt(
    attemptId: string,
    answers: Array<{ questionId: string; selectedOptionId?: string }>,
  ): Promise<ExamResult> {
    return request(`/exams/attempts/${attemptId}/submit`, {
      method: "POST",
      body: JSON.stringify({ answers }),
    });
  },

  async getHistory(): Promise<any[]> {
    return request("/exams/history/my-attempts");
  },
};
