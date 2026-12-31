import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi, type MockInstance } from "vitest";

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
  passMarkPercentage: 50,
};

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

const openExam = async (started: Awaited<ReturnType<typeof api.exams.start>> = attempt) => {
  vi.spyOn(Route, "useSearch").mockReturnValue({ examId: "e1" });
  vi.spyOn(api.exams, "start").mockResolvedValue(started);
  const submit = vi.spyOn(api.exams, "submitAttempt").mockResolvedValue(graded);
  const Exam = Route.options.component as React.ComponentType;
  render(<Exam />);
  await advance(0);
  return submit;
};

let save: MockInstance<typeof api.exams.saveAnswers>;

beforeEach(() => {
  save = vi.spyOn(api.exams, "saveAnswers").mockResolvedValue({ attemptId: "a1", saved: 1 });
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

const withServerAnswer = {
  ...attempt,
  questions: attempt.questions.map((q) => ({ ...q, selectedOptionId: "o1" })),
};

it("saves a selection to the server during the exam, once", async () => {
  await openExam();
  fireEvent.click(screen.getByText("First option"));
  fireEvent.click(screen.getByText("Second option"));
  await advance(1_000);
  expect(screen.getByText("Answers saved")).toBeTruthy();
  await advance(10_000);
  expect(save.mock.calls).toEqual([["a1", [{ questionId: "q1", selectedOptionId: "o2" }], false]]);
});

it("retries a failed save and tells the student", async () => {
  save.mockRejectedValueOnce(new Error("offline"));
  await openExam();
  fireEvent.click(screen.getByText("First option"));
  await advance(1_000);
  expect(screen.getByText("Not saved yet, retrying…")).toBeTruthy();
  await advance(5_000);
  expect(save).toHaveBeenCalledTimes(2);
  expect(screen.getByText("Answers saved")).toBeTruthy();
});

it("saves immediately when the page is closed", async () => {
  await openExam();
  fireEvent.click(screen.getByText("First option"));
  window.dispatchEvent(new Event("pagehide"));
  expect(save).toHaveBeenCalledWith("a1", [{ questionId: "q1", selectedOptionId: "o1" }], true);
});

it("restores answers from the server when this browser has none", async () => {
  const submit = await openExam(withServerAnswer);
  await advance(60_000);
  expect(save).not.toHaveBeenCalled();
  expect(submit).toHaveBeenCalledWith("a1", [{ questionId: "q1", selectedOptionId: "o1" }]);
});

it.each([
  ["keeps and sends a newer selection that never reached the server", { q1: "o1" }, "o2"],
  ["prefers a server answer changed on another device", { q1: "o2" }, "o1"],
])("%s", async (_name, synced, expected) => {
  localStorage.setItem("assessly_attempt_a1", JSON.stringify({ answers: { q1: "o2" }, synced }));
  const submit = await openExam(withServerAnswer);
  await advance(1_000); // React applies the finished save when this step ends
  await advance(59_000);
  expect(save).toHaveBeenCalledTimes(expected === "o2" ? 1 : 0);
  expect(submit).toHaveBeenCalledWith("a1", [{ questionId: "q1", selectedOptionId: expected }]);
});

it("shows the existing result when the server already closed the attempt", async () => {
  const submit = await openExam();
  submit.mockRejectedValue(Object.assign(new Error("closed"), { status: 409 }));
  const results = vi
    .spyOn(api.exams, "getResults")
    .mockResolvedValue({ ...graded, status: "TIMED_OUT" });
  await advance(60_000);
  expect(results).toHaveBeenCalledWith("a1");
  expect(screen.queryByText("Finish Exam")).toBeNull();
});
