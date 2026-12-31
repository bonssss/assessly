import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, authStorage } from "@/lib/api";
import { AuthProvider, useAuth } from "@/lib/auth-context";

const user = {
  id: "u",
  fullName: "Old Name",
  email: "u@example.com",
  role: "STUDENT" as const,
  status: "ACTIVE" as const,
};
const profile = {
  ...user,
  fullName: "New Name",
  enrollments: [{ status: "ACTIVE", department: { id: "d", name: "Law", status: "ACTIVE" } }],
  trialUsage: { usedCount: 1, quotaLimit: 5 },
  entitlements: [],
};

const reply = (status: number, data: unknown = {}) =>
  new Response(JSON.stringify({ data }), { status });

const Who = () => <p>{useAuth().user?.fullName ?? "logged out"}</p>;
const open = async () => {
  await act(async () => {
    render(
      <AuthProvider>
        <Who />
      </AuthProvider>,
    );
  });
};

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  authStorage.setToken("token");
  authStorage.setUser(user);
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it.each([
  ["the connection fails", () => Promise.reject(new TypeError("Failed to fetch"))],
  ["the server has an error", () => Promise.resolve(reply(500))],
  ["there are too many requests", () => Promise.resolve(reply(429))],
])("stays logged in when %s", async (_name, respond) => {
  fetchMock.mockImplementation(respond);
  await open();
  expect(screen.getByText("Old Name")).toBeTruthy();
  expect(authStorage.getToken()).toBe("token");
});

it.each([401, 403])("logs out when the server refuses the account with %i", async (status) => {
  fetchMock.mockResolvedValue(reply(status));
  await open();
  expect(screen.getByText("logged out")).toBeTruthy();
  expect(authStorage.getToken()).toBeNull();
});

it("logs out when a later request finds the session has ended", async () => {
  fetchMock.mockResolvedValueOnce(reply(200, profile)).mockResolvedValue(reply(401));
  await open();
  expect(screen.getByText("New Name")).toBeTruthy();
  await act(() => api.exams.getHistory().catch(() => {}));
  expect(screen.getByText("logged out")).toBeTruthy();
});

it("reads the profile in the shape the server sends", async () => {
  fetchMock.mockResolvedValue(reply(200, profile));
  const me = await api.auth.getMe();
  expect(me.user.fullName).toBe("New Name");
  expect(me.departments).toEqual([{ id: "d", name: "Law", status: "ACTIVE" }]);
});

it("switches to the new token after a password change", async () => {
  fetchMock.mockResolvedValue(reply(200, { message: "ok", token: "new-token" }));
  await api.auth.changePassword({ currentPassword: "a", newPassword: "b" });
  expect(authStorage.getToken()).toBe("new-token");
});

it("ignores a late rejection of the token used before a password change", async () => {
  fetchMock.mockImplementation(async () => {
    authStorage.setToken("new-token");
    return reply(401);
  });
  await api.exams.getHistory().catch(() => {});
  expect(authStorage.getToken()).toBe("new-token");
});
