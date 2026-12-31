import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const navigate = vi.fn();
  return {
    ...(await importOriginal<typeof import("@tanstack/react-router")>()),
    useNavigate: () => navigate,
    Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
  };
});

import { api } from "@/lib/api";
import { Route } from "@/routes/exam";

const attempt = {
  attemptId: "a1",
  examId: "e1",
  examTitle: "Exam",
  durationMinutes: 1,
  deadlineAt: "",
  remainingSeconds: 60,
  questions: [
    {
      sequence: 1,
      marks: 1,
      question: {
        id: "q1",
        body: "Question?",
        difficulty: "EASY",
        options: [
          { id: "o1", optionText: "First option", sortOrder: 0 },
          { id: "o2", optionText: "Second option", sortOrder: 1 },
        ],
      },
    },
  ],
};
const graded = {
  attemptId: "a1",
  status: "COMPLETED",
  totalQuestions: 1,
  correctAnswers: 1,
  obtainedMarks: 1,
  totalMarks: 1,
  percentage: 100,
};

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

const openExam = async () => {
  vi.spyOn(Route, "useSearch").mockReturnValue({ examId: "e1" });
  vi.spyOn(api.exams, "start").mockResolvedValue(attempt);
  const submit = vi.spyOn(api.exams, "submitAttempt").mockResolvedValue(graded);
  const Exam = Route.options.component as React.ComponentType;
  render(<Exam />);
  await advance(0);
  return submit;
};

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("submits the answers selected during the exam when time runs out, once", async () => {
  const submit = await openExam();
  await advance(5_000);
  fireEvent.click(screen.getByText("First option"));
  await advance(1_000);
  fireEvent.click(screen.getByText("Second option"));
  await advance(50_000);
  expect(submit).not.toHaveBeenCalled();

  await advance(10_000);
  expect(submit).toHaveBeenCalledTimes(1);
  expect(submit).toHaveBeenCalledWith("a1", [{ questionId: "q1", selectedOptionId: "o2" }]);
});

it("submits on the first tick after the deadline when the tab was suspended", async () => {
  const submit = await openExam();
  fireEvent.click(screen.getByText("First option"));
  vi.setSystemTime(Date.now() + 60_000);
  await advance(1_000);
  expect(submit).toHaveBeenCalledWith("a1", [{ questionId: "q1", selectedOptionId: "o1" }]);
});

it("restores answers saved in this browser and submits them when time runs out", async () => {
  localStorage.setItem("assessly_attempt_a1", JSON.stringify({ answers: { q1: "o2" }, flags: {} }));
  const submit = await openExam();
  await advance(60_000);
  expect(submit).toHaveBeenCalledWith("a1", [{ questionId: "q1", selectedOptionId: "o2" }]);
});
