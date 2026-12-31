import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/components/StudentShell", () => ({
  StudentShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import { api } from "@/lib/api";
import { Route } from "@/routes/payments";

const pkg = (id: string, name: string, scope: string) => ({
  id,
  name,
  scope,
  price: 1,
  durationDays: 1,
});
const department = (id: string, name: string) => ({
  status: "ACTIVE",
  department: { id, name, status: "ACTIVE" },
});

beforeEach(() => {
  vi.spyOn(api.payments, "getPackages").mockResolvedValue([
    pkg("dept", "Department Pass", "DEPARTMENT"),
    pkg("all", "All Pass", "ALL_DEPARTMENTS"),
  ]);
  vi.spyOn(api.payments, "getInstructions").mockResolvedValue([]);
  vi.spyOn(api.payments, "listMyPayments").mockResolvedValue([]);
  vi.spyOn(api.auth, "getMe").mockResolvedValue({
    enrollments: [department("d1", "Law"), department("d2", "Medicine")],
  } as never);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const renderPage = async () => {
  const submit = vi.spyOn(api.payments, "submitPayment").mockResolvedValue({});
  const Payments = Route.options.component as React.ComponentType;
  const { container } = render(<Payments />);
  await screen.findByText("Law");
  fireEvent.change(container.querySelector('input[type="file"]')!, {
    target: { files: [new File(["x"], "r.png", { type: "image/png" })] },
  });
  return { submit, form: container.querySelector("form")! };
};

it("requires a department for a department pass and sends the one chosen", async () => {
  const { submit, form } = await renderPage();
  fireEvent.submit(form);
  expect(submit).not.toHaveBeenCalled();

  fireEvent.change(screen.getByLabelText("Department This Pass Unlocks"), {
    target: { value: "d2" },
  });
  fireEvent.submit(form);
  await waitFor(() => expect(submit).toHaveBeenCalled());
  expect(submit.mock.calls[0]![0].get("departmentId")).toBe("d2");
});

it("does not ask for a department for an all-department package", async () => {
  const { submit, form } = await renderPage();
  fireEvent.click(screen.getByText("All Pass"));
  expect(screen.queryByLabelText("Department This Pass Unlocks")).toBeNull();
  fireEvent.submit(form);
  await waitFor(() => expect(submit).toHaveBeenCalled());
  expect(submit.mock.calls[0]![0].has("departmentId")).toBe(false);
});
