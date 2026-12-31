import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ user: { id: "me", role: "ADMIN" } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth }));

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));

import { SettingsSection } from "@/components/admin/sections/SettingsSection";
import { StudentsSection } from "@/components/admin/sections/StudentsSection";
import { ExamResultSummary } from "@/components/exam/ExamResultSummary";
import { api } from "@/lib/api";

const person = (id: string, role: string) => ({
  id,
  role,
  fullName: id,
  email: `${id}@example.com`,
  status: "ACTIVE",
  createdAt: "2026-01-01",
  departments: [],
});

const settings = {
  freeTrialQuestions: 8,
  passMarkPercentage: 60,
  telebirr: { accountNumber: "0911111111", displayName: "T", instructions: "Pay", active: true },
  cbe: { accountNumber: "1000111111111", displayName: "C", instructions: "Transfer", active: true },
};

beforeEach(() => {
  vi.spyOn(api.admin, "getSettings").mockResolvedValue(settings);
  vi.spyOn(api.admin, "listAllUsers").mockResolvedValue([
    person("me", "ADMIN"),
    person("student", "STUDENT"),
    person("admin", "ADMIN"),
    person("super", "SUPER_ADMIN"),
  ]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("offers suspend only for people the current admin may manage", async () => {
  auth.user.role = "ADMIN";
  render(<StudentsSection />);
  await screen.findByText("student@example.com");
  expect(screen.getAllByTitle("Suspend user")).toHaveLength(1);

  cleanup();
  auth.user.role = "SUPER_ADMIN";
  render(<StudentsSection />);
  await screen.findByText("student@example.com");
  expect(screen.getAllByTitle("Suspend user")).toHaveLength(3);
});

it("locks payout accounts for an admin", async () => {
  auth.user.role = "ADMIN";
  render(<SettingsSection />);
  expect(await screen.findByLabelText("Telebirr account number")).toBeDisabled();
  expect(screen.getByLabelText("CBE account number")).toBeDisabled();
  expect(screen.getByLabelText("Free trial quota")).toBeEnabled();
});

it("saves only the setting that changed", async () => {
  auth.user.role = "SUPER_ADMIN";
  const update = vi.spyOn(api.admin, "updateSettings").mockResolvedValue(settings);
  render(<SettingsSection />);
  fireEvent.change(await screen.findByLabelText("CBE account number"), {
    target: { value: "1000222222222" },
  });
  fireEvent.click(screen.getByText("Save Platform Settings"));
  await waitFor(() => expect(update).toHaveBeenCalledWith({ cbeAccount: "1000222222222" }));
});

it("shows the stored quota and pass mark, and what the server saved", async () => {
  const update = vi
    .spyOn(api.admin, "updateSettings")
    .mockResolvedValue({ ...settings, passMarkPercentage: 70 });
  render(<SettingsSection />);
  expect(await screen.findByLabelText("Free trial quota")).toHaveValue(8);
  const passMark = screen.getByLabelText("Pass mark");
  expect(passMark).toHaveValue(60);

  fireEvent.change(passMark, { target: { value: "70" } });
  fireEvent.click(screen.getByText("Save Platform Settings"));
  await waitFor(() => expect(update).toHaveBeenCalledWith({ passMarkPercentage: 70 }));
  await waitFor(() => expect(screen.getByLabelText("Pass mark")).toHaveValue(70));
});

it("offers a retry instead of made-up values when settings cannot be loaded", async () => {
  vi.spyOn(api.admin, "getSettings").mockRejectedValueOnce(new Error("offline"));
  render(<SettingsSection />);
  fireEvent.click(await screen.findByText("Try again"));
  expect(await screen.findByLabelText("Pass mark")).toHaveValue(60);
});

it("judges an exam result against the stored pass mark", () => {
  const result = { percentage: 55, passMarkPercentage: 60, results: [] };
  render(<ExamResultSummary examTitle="Exam" result={result} onRetake={() => {}} />);
  expect(screen.getByText("Fail")).toBeTruthy();
  expect(screen.getByText("60%")).toBeTruthy();
});
