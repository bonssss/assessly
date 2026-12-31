import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  user: { fullName: "Old Name", email: "u@example.com", role: "STUDENT", status: "ACTIVE" },
  refreshMe: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/StudentShell", () => ({
  StudentShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import { api } from "@/lib/api";
import { Route } from "@/routes/profile";

const save = async (name: string) => {
  const Profile = Route.options.component as React.ComponentType;
  render(<Profile />);
  fireEvent.change(screen.getByDisplayValue("Old Name"), { target: { value: name } });
  await act(async () => {
    fireEvent.click(screen.getByText("Save changes"));
  });
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("saves the new name and refreshes it everywhere", async () => {
  const update = vi.spyOn(api.auth, "updateProfile").mockResolvedValue();
  await save(" New Name ");
  expect(update).toHaveBeenCalledWith({ fullName: "New Name" });
  expect(auth.refreshMe).toHaveBeenCalled();
  expect(toast.success).toHaveBeenCalled();
});

it("reports a failed save instead of claiming success", async () => {
  vi.spyOn(api.auth, "updateProfile").mockRejectedValue(new Error("offline"));
  await save("New Name");
  expect(toast.error).toHaveBeenCalledWith("offline");
  expect(toast.success).not.toHaveBeenCalled();
});
