import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ user: { id: "me", role: "ADMIN" } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth }));

import { SettingsSection } from "@/components/admin/sections/SettingsSection";
import { StudentsSection } from "@/components/admin/sections/StudentsSection";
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

beforeEach(() => {
  vi.spyOn(api.admin, "getSettings").mockResolvedValue({
    freeTrialQuestions: 5,
    passMarkPercentage: 50,
    telebirr: { accountNumber: "0911111111", instructions: "Pay" },
    cbe: { accountNumber: "1000111111111", instructions: "Transfer" },
  });
  vi.spyOn(api.admin, "listUsers").mockResolvedValue([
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
  const update = vi.spyOn(api.admin, "updateSettings").mockResolvedValue({});
  render(<SettingsSection />);
  fireEvent.change(await screen.findByLabelText("CBE account number"), {
    target: { value: "1000222222222" },
  });
  fireEvent.click(screen.getByText("Save Platform Settings"));
  await waitFor(() => expect(update).toHaveBeenCalledWith({ cbeAccount: "1000222222222" }));
});
