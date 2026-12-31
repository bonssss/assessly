import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

Object.assign(process.env, {
  NODE_ENV: "development",
  JWT_SECRET: "unit-test-secret",
  DATABASE_URL: "postgresql://test:test@127.0.0.1:1/test",
  STORAGE_DRIVER: "local",
});

const PASSWORD = "old-password";
let user: any;

const fakePrisma: any = {
  user: {
    findUnique: async () => ({ ...user }),
    update: async ({ data }: any) => Object.assign(user, data),
  },
  passwordResetToken: {
    findUnique: async () => ({ id: "r", userId: user.id, used: false, expiresAt: new Date(Date.now() + 60_000), user }),
    update: async () => ({}),
    updateMany: async () => ({}),
  },
  auditLog: { create: async () => ({}) },
  $transaction: async (work: any) => work(fakePrisma),
};

describe("Login sessions", () => {
  let server: Server;
  let originalHash: string;
  let call: (method: string, path: string, token?: string, body?: unknown) => Promise<{ status: number; headers: Headers; data: any }>;

  before(async () => {
    (globalThis as any).prisma = fakePrisma;
    const { default: app } = await import("../../src/app.js");
    const { hashPassword } = await import("../../src/common/utils/password.js");
    originalHash = await hashPassword(PASSWORD);
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const { port } = server.address() as AddressInfo;
    call = async (method, path, token, body) => {
      const res = await fetch(`http://127.0.0.1:${port}/api/v1/auth/${path}`, {
        method,
        headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, headers: res.headers, data: ((await res.json()) as any).data };
    };
  });

  after(() => {
    server?.closeAllConnections();
    server?.close();
    delete (globalThis as any).prisma;
  });

  beforeEach(() => {
    user = { id: "u", email: "u@example.com", fullName: "U", role: "STUDENT", status: "ACTIVE", passwordHash: originalHash };
  });

  const login = async (password = PASSWORD): Promise<string> => {
    const res = await call("POST", "login", undefined, { email: user.email, password });
    assert.equal(res.status, 200);
    return res.data.token;
  };
  const me = async (token: string) => (await call("GET", "me", token)).status;

  it("logs out other devices when the password changes, but not the one that changed it", async () => {
    const thisDevice = await login();
    const otherDevice = await login();
    assert.equal(await me(otherDevice), 200);

    const res = await call("POST", "change-password", thisDevice, { currentPassword: PASSWORD, newPassword: "new-password" });
    assert.equal(res.status, 200);
    assert.equal(await me(otherDevice), 401);
    assert.equal(await me(thisDevice), 401);
    assert.equal(await me(res.data.token), 200);
    assert.equal(await me(await login("new-password")), 200);
  });

  it("logs out every device when the password is reset", async () => {
    const token = await login();
    const res = await call("POST", "reset-password", undefined, { token: "a".repeat(64), newPassword: "new-password" });
    assert.equal(res.status, 200);
    assert.equal(await me(token), 401);
  });

  it("rejects tokens issued before sessions were tied to the password", async () => {
    const { signToken } = await import("../../src/common/utils/jwt.js");
    assert.equal(await me(signToken({ userId: "u", email: user.email, role: "STUDENT" })), 401);
  });

  it("does not count profile reads against the login limit", async () => {
    const token = await login();
    const statuses = await Promise.all(Array.from({ length: 30 }, () => me(token)));
    assert.deepEqual([...new Set(statuses)], [200]);
    await login();
  });
});
