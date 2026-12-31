import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PaymentsSection } from "@/components/admin/sections/PaymentsSection";
import { api } from "@/lib/api";
import { API_BASE_URL } from "@/lib/api/client";

const fetchMock = vi.fn();
const reply = (data: unknown) => new Response(JSON.stringify({ success: true, data }));
const pending = { id: "p1", status: "PENDING", transactionRef: "TX1", channel: "CBE", amount: 399 };

beforeEach(() => {
  localStorage.setItem("assessly_token", "token");
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("uses the routes and field names the backend expects", async () => {
  fetchMock.mockImplementation(async () => reply([]));
  await api.payments.listMyPayments();
  await api.payments.listPendingPayments();
  await api.payments.approve("p1", "ok");
  await api.payments.reject("p1", "blurry");

  const calls = fetchMock.mock.calls.map(([url, init]) => [
    url.replace(API_BASE_URL, ""),
    init.body && JSON.parse(init.body),
  ]);
  expect(calls).toEqual([
    ["/payments/me", undefined],
    ["/payments/admin/queue?status=PENDING", undefined],
    ["/payments/p1/approve", { decisionNote: "ok" }],
    ["/payments/p1/reject", { decisionNote: "blurry" }],
  ]);
});

it("uses a cloud signed URL directly", async () => {
  fetchMock.mockResolvedValueOnce(reply({ signedUrl: "https://bucket.example/r.png?sig=1" }));
  expect(await api.payments.getReceiptPreviewUrl("p1")).toBe("https://bucket.example/r.png?sig=1");
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("shows a locally stored receipt by fetching it with the auth header", async () => {
  URL.createObjectURL = vi.fn(() => "blob:receipt");
  URL.revokeObjectURL = vi.fn();
  fetchMock
    .mockResolvedValueOnce(reply([pending]))
    .mockResolvedValueOnce(reply({ signedUrl: "/api/v1/payments/receipts/r.png" }))
    .mockResolvedValueOnce(new Response("image"));
  render(<PaymentsSection />);
  fireEvent.click(await screen.findByTitle("View uploaded receipt"));

  expect(await screen.findByAltText("Payment receipt proof")).toHaveAttribute(
    "src",
    "blob:receipt",
  );
  const [url, init] = fetchMock.mock.calls[2]!;
  expect(url).toBe(`${new URL(API_BASE_URL).origin}/api/v1/payments/receipts/r.png`);
  expect(init.headers.Authorization).toBe("Bearer token");

  fireEvent.click(screen.getByLabelText("Close modal"));
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:receipt");
});

it("rejects a payment only after a reason is given", async () => {
  fetchMock.mockImplementation(async () => reply([pending]));
  render(<PaymentsSection />);

  fireEvent.click(await screen.findByText("Reject"));
  fireEvent.click(await screen.findByText("Cancel"));
  expect(fetchMock).toHaveBeenCalledTimes(1);

  fireEvent.click(await screen.findByText("Reject"));
  expect(await screen.findByText("Reject payment")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "blurry" } });
  fireEvent.click(screen.getByText("Reject payment"));
  await waitFor(() => expect(fetchMock.mock.calls[1]?.[0]).toContain("/payments/p1/reject"));
  expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({ decisionNote: "blurry" });
});
