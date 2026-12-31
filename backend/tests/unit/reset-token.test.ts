import { after, before, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import nodemailer from "nodemailer";

Object.assign(process.env, {
  NODE_ENV: "development",
  JWT_SECRET: "unit-test-secret",
  DATABASE_URL: "postgresql://test:test@127.0.0.1:1/test",
  CLIENT_URL: "http://localhost:8080",
  EMAIL_USER: "test",
  EMAIL_PASS: "test",
});

const user = { id: "u", email: "u@example.com", fullName: "U", role: "STUDENT", status: "ACTIVE", passwordHash: "old" };
let records: any[];
let emails: any[];

const fakePrisma: any = {
  user: {
    findUnique: async () => user,
    update: async ({ data }: any) => Object.assign(user, data),
  },
  passwordResetToken: {
    create: async ({ data }: any) => records.push({ id: `r${records.length}`, used: false, user, ...data }),
    findUnique: async ({ where }: any) => records.find((r) => r.token === where.token) ?? null,
    update: async ({ where, data }: any) => Object.assign(records.find((r) => r.id === where.id), data),
    updateMany: async ({ data }: any) => records.filter((r) => !r.used).forEach((r) => Object.assign(r, data)),
  },
  auditLog: { create: async () => ({}) },
  $transaction: async (work: any) => work(fakePrisma),
};

describe("Password reset tokens", () => {
  let authService: any;
  const transport = mock.method(nodemailer, "createTransport", () => ({
    sendMail: async (email: any) => (emails.push(email), { messageId: "test" }),
  }) as any);
  const log = mock.method(console, "log", () => {});

  before(async () => {
    (globalThis as any).prisma = fakePrisma;
    ({ authService } = await import("../../src/modules/auth/auth.service.js"));
  });

  after(() => {
    transport.mock.restore();
    log.mock.restore();
    delete (globalThis as any).prisma;
  });

  beforeEach(() => {
    records = [];
    emails = [];
    user.passwordHash = "old";
  });

  const reset = (token: string) => authService.resetPassword({ token, newPassword: "new-password" });
  const requestToken = async (): Promise<string> => {
    await authService.forgotPassword({ email: user.email });
    return emails.at(-1).text.match(/token=([0-9a-f]{64})/)[1];
  };

  it("stores only a hash, which cannot be used to reset the password", async () => {
    const emailed = await requestToken();
    assert.notEqual(records[0].token, emailed);
    await assert.rejects(reset(records[0].token), /Invalid or expired/);
    assert.equal(user.passwordHash, "old");
  });

  it("accepts the emailed token once", async () => {
    const emailed = await requestToken();
    await reset(emailed);
    assert.notEqual(user.passwordHash, "old");
    await assert.rejects(reset(emailed), /Invalid or expired/);
  });

  it("refuses tokens stored unhashed by older versions", async () => {
    const old = "a".repeat(64);
    records.push({ id: "old", userId: "u", user, token: old, used: false, expiresAt: new Date(Date.now() + 60_000) });
    await assert.rejects(reset(old), /Invalid or expired/);
  });
});
