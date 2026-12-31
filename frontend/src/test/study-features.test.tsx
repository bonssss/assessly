import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/components/StudentShell", () => ({
  StudentShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));

import { AuditSection } from "@/components/admin/sections/AuditSection";
import { ExamsSection } from "@/components/admin/sections/ExamsSection";
import { PackagesSection } from "@/components/admin/sections/PackagesSection";
import { QuestionsSection } from "@/components/admin/sections/QuestionsSection";
import { NotificationBell } from "@/components/NotificationBell";
import { api } from "@/lib/api";
import type { StudyInsights } from "@/lib/api/insights.api";
import { listAll } from "@/lib/api/list-all";
import { toCsv } from "@/lib/csv";
import { daysUntil, focusTopic, studyPlan } from "@/lib/study-plan";
import { Route as Mistakes } from "@/routes/mistakes";
import { Route as Practice } from "@/routes/practice";
import { Route as Progress } from "@/routes/progress";
import { Route as Results } from "@/routes/results";

const department = { id: "d", name: "Computing", code: "CS" };
const topic = (name: string, level: "new" | "weak" | "strong", mastery: number) => ({
  topic: name,
  questionCount: 5,
  answered: 4,
  mastery,
  level,
});
const insights: StudyInsights = {
  departments: [
    {
      department,
      readiness: { score: 62, topicScore: 62, examScore: null, answersNeeded: 0 },
      topics: [topic("Nets", "weak", 30), topic("Algo", "strong", 90), topic("OS", "new", 0)],
    },
  ],
  activity: {
    currentStreak: 3,
    longestStreak: 7,
    answeredToday: 4,
    days: [{ date: "2027-01-01", count: 4 }],
  },
  totals: { answered: 20, correct: 15, examsTaken: 0, mistakesMastered: 1, reviewsDue: 2 },
};
const question = {
  id: "q1",
  departmentId: "d",
  topic: "Nets",
  body: "What is TCP?",
  difficulty: "EASY",
  options: [
    { id: "o1", optionText: "A protocol" },
    { id: "o2", optionText: "A cable" },
  ],
};
const show = (route: { options: { component?: unknown } }) => {
  const Page = route.options.component as React.ComponentType;
  return render(<Page />);
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

it("plans reviews first, then the weakest topic, then a first exam", () => {
  expect(studyPlan(insights).map((step) => step.id)).toEqual(["mistakes", "topic", "exam"]);
  expect(focusTopic(insights)?.topic.topic).toBe("Nets");
});

it("counts whole days to the exam", () => {
  const now = new Date(2026, 11, 31, 23, 30);
  expect(daysUntil("2027-01-01", now)).toBe(1);
  expect(daysUntil("2026-12-31", now)).toBe(0);
  expect(daysUntil("nonsense", now)).toBeNull();
});

it("exports safe CSV", () => {
  const rows = [{ name: '=HYPERLINK("x")', note: "a, b", n: -5 }];
  expect(
    toCsv(rows, [
      ["Name", (r) => r.name],
      ["Note", (r) => r.note],
      ["N", (r) => r.n],
    ]),
  ).toBe('Name,Note,N\r\n"\'=HYPERLINK(""x"")","a, b",-5');
});

it("loads every page of a list", async () => {
  const pages = [["a", "b"], ["c"]];
  const all = await listAll(async (page) => ({ items: pages[page - 1] ?? [], total: 3 }));
  expect(all).toEqual(["a", "b", "c"]);
});

it("shows readiness, topics and achievements", async () => {
  vi.spyOn(api.insights, "getStudyInsights").mockResolvedValue(insights);
  show(Progress);
  expect(await screen.findByLabelText("Readiness 62%")).toBeInTheDocument();
  expect(screen.getByText("30% · Weak")).toBeInTheDocument();
  expect(screen.getByText("Study 7 days in a row: done")).toBeInTheDocument();
});

it("reviews a mistake and shows the explanation", async () => {
  vi.spyOn(api.insights, "getMistakes").mockResolvedValue({
    dueCount: 1,
    upcomingCount: 0,
    masteredCount: 0,
    nextDueAt: null,
    questions: [{ ...question, correctReviews: 1 }],
  });
  const submit = vi.spyOn(api.questions, "submitPractice").mockResolvedValue({
    isCorrect: true,
    score: 1,
    quotaRemaining: 1,
    correctOptionId: "o1",
    explanation: "It is a protocol.",
  });
  show(Mistakes);
  fireEvent.click(await screen.findByText("A protocol"));
  fireEvent.click(screen.getByText("Check Answer"));
  expect(await screen.findByText("It is a protocol.")).toBeInTheDocument();
  expect(submit).toHaveBeenCalledWith("q1", "o1");
  expect(screen.getByText("Finish")).toBeInTheDocument();
});

it("draws random practice questions for the chosen filters", async () => {
  vi.spyOn(Practice, "useSearch").mockReturnValue({ departmentId: "d", topic: "Nets" });
  const navigate = vi.fn();
  vi.spyOn(Practice, "useNavigate").mockReturnValue(navigate);
  vi.spyOn(api.insights, "getStudyInsights").mockResolvedValue(insights);
  vi.spyOn(api.entitlements, "getStatus").mockRejectedValue(new Error("offline"));
  const list = vi
    .spyOn(api.questions, "list")
    .mockResolvedValue({ total: 1, page: 1, limit: 5, totalPages: 1, questions: [question] });
  show(Practice);
  expect(await screen.findByText("What is TCP?")).toBeInTheDocument();
  expect(list).toHaveBeenCalledWith({ limit: 5, random: true, departmentId: "d", topic: "Nets" });
  fireEvent.change(screen.getByLabelText("Difficulty"), { target: { value: "HARD" } });
  expect(navigate).toHaveBeenCalledWith({
    search: { departmentId: "d", topic: "Nets", difficulty: "HARD" },
    replace: true,
  });
});

it("opens a past result without a retake button", async () => {
  vi.spyOn(Results, "useSearch").mockReturnValue({ attemptId: "a1" });
  vi.spyOn(api.exams, "getResults").mockResolvedValue({
    attemptId: "a1",
    examTitle: "Mock 1",
    status: "COMPLETED",
    totalQuestions: 1,
    correctAnswers: 1,
    obtainedMarks: 1,
    totalMarks: 1,
    percentage: 100,
    passMarkPercentage: 50,
    submittedAt: "2026-01-05T10:00:00Z",
  });
  show(Results);
  expect(await screen.findByText("Mock 1")).toBeInTheDocument();
  expect(screen.queryByText(/Retake Exam/)).toBeNull();
  expect(screen.getByText(/shows your score only/)).toBeInTheDocument();
});

it("marks notifications as seen once the list is closed", async () => {
  vi.spyOn(api.notifications, "list").mockResolvedValue([
    {
      id: "n1",
      title: "Payment approved",
      body: "Pass",
      createdAt: "2026-12-01T00:00:00Z",
      target: "payments",
    },
  ]);
  render(<NotificationBell userId="u-seen" />);
  fireEvent.click(await screen.findByLabelText("Notifications, 1 new"));
  expect(await screen.findByText("Payment approved")).toBeInTheDocument();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  await waitFor(() => expect(screen.getByLabelText("Notifications")).toBeInTheDocument());
});

it("edits a question with its current content", async () => {
  vi.spyOn(api.questions, "listAll").mockResolvedValue([
    {
      ...question,
      department,
      marks: "2",
      explanation: null,
      status: "PUBLISHED",
      options: [
        { optionText: "A protocol", isCorrect: true },
        { optionText: "A cable", isCorrect: false },
      ],
    },
  ]);
  const update = vi.spyOn(api.questions, "updateQuestion").mockResolvedValue({});
  render(<QuestionsSection departments={[department]} getDeptName={() => ""} />);
  fireEvent.click(await screen.findByTitle("Edit question"));
  fireEvent.change(screen.getByDisplayValue("What is TCP?"), { target: { value: "What is UDP?" } });
  await act(async () => {
    fireEvent.click(screen.getByText("Save Changes"));
  });
  expect(update).toHaveBeenCalledWith("q1", {
    body: "What is UDP?",
    topic: "Nets",
    difficulty: "EASY",
    marks: 2,
    explanation: "",
    status: "PUBLISHED",
    options: [
      { optionText: "A protocol", isCorrect: true, sortOrder: 0 },
      { optionText: "A cable", isCorrect: false, sortOrder: 1 },
    ],
  });
});

it("edits an exam and asks before deleting it", async () => {
  vi.spyOn(api.questions, "listAll").mockResolvedValue([question]);
  vi.spyOn(api.exams, "listAll").mockResolvedValue([
    {
      id: "e1",
      title: "Mock 1",
      department,
      durationMinutes: 30,
      instructions: null,
      feedbackPolicy: "AFTER_SUBMISSION",
      status: "PUBLISHED",
      questionIds: ["q1", "archived"],
    },
  ]);
  const update = vi.spyOn(api.exams, "update").mockResolvedValue({});
  const remove = vi
    .spyOn(api.exams, "delete")
    .mockResolvedValue({ message: "Exam removed", archived: true });
  render(<ExamsSection departments={[department]} getDeptName={() => ""} />);
  fireEvent.click(await screen.findByTitle("Edit exam"));
  await act(async () => {
    fireEvent.click(screen.getByText("Save Changes"));
  });
  expect(update.mock.calls[0]).toEqual([
    "e1",
    expect.objectContaining({ title: "Mock 1", questionIds: ["q1"] }),
  ]);

  fireEvent.click(await screen.findByTitle("Delete exam"));
  expect(remove).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.click(await screen.findByText("Delete exam"));
  });
  expect(remove).toHaveBeenCalledWith("e1");
});

it("changes a package price without touching what it unlocks", async () => {
  vi.spyOn(api.payments, "listAllPackages").mockResolvedValue([
    {
      id: "p1",
      name: "Semester",
      price: "399",
      currency: "ETB",
      scope: "DEPARTMENT",
      durationDays: 120,
      status: "PUBLISHED",
    },
  ]);
  const update = vi.spyOn(api.payments, "updatePackage").mockResolvedValue({} as never);
  render(<PackagesSection />);
  fireEvent.click(await screen.findByTitle("Edit package"));
  fireEvent.change(screen.getByLabelText("Price (ETB)"), { target: { value: "450" } });
  await act(async () => {
    fireEvent.click(screen.getByText("Save Package"));
  });
  expect(update).toHaveBeenCalledWith("p1", {
    name: "Semester",
    price: 450,
    status: "PUBLISHED",
    durationDays: 120,
  });
});

it("lists who did what in the audit log", async () => {
  vi.spyOn(api.admin, "listAuditLogs").mockResolvedValue({
    data: [
      {
        id: "l1",
        action: "EXAM_ARCHIVED",
        metadata: { title: "Mock 1" },
        createdAt: "2026-12-01T00:00:00Z",
        actor: { fullName: "Admin A", email: "a@x.test" },
      },
    ],
    pagination: { total: 1, totalPages: 1 },
  });
  render(<AuditSection />);
  expect(await screen.findByText("Exam archived")).toBeInTheDocument();
  expect(screen.getByText("title: Mock 1")).toBeInTheDocument();
});

it("reads lists that send the page count next to the data", async () => {
  // The shape the users, audit log and resources endpoints really send
  const body = { success: true, data: [{ id: "x" }], pagination: { total: 1, totalPages: 1 } };
  const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify(body)));
  vi.stubGlobal("fetch", fetchMock);
  expect(await api.admin.listAllUsers()).toEqual([{ id: "x" }]);
  expect(await api.resources.listAll()).toEqual([{ id: "x" }]);
  expect((await api.admin.listAuditLogs()).pagination.totalPages).toBe(1);
  expect(fetchMock).toHaveBeenCalledTimes(3);
  vi.unstubAllGlobals();
});
