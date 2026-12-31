import { after, before, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

// Runs the real Express app against an in-memory Prisma stand-in: no database, no email.
Object.assign(process.env, {
  NODE_ENV: "development",
  JWT_SECRET: "unit-test-secret",
  DATABASE_URL: "postgresql://test:test@127.0.0.1:1/test",
  EMAIL_USER: "",
  EMAIL_PASS: "",
  STORAGE_DRIVER: "local",
});

const users = [
  { id: "student", email: "student@example.com", fullName: "Student", role: "STUDENT", status: "ACTIVE", passwordHash: "hash" },
  { id: "other", email: "other@example.com", fullName: "Other", role: "STUDENT", status: "ACTIVE", passwordHash: "hash" },
  { id: "admin", email: "admin@example.com", fullName: "Admin", role: "ADMIN", status: "ACTIVE", passwordHash: "hash" },
];
const question = {
  id: "q1",
  body: "Question?",
  marks: 1,
  explanation: "SECRET-EXPLANATION",
  options: [
    { id: "right", optionText: "A", isCorrect: true, sortOrder: 0 },
    { id: "wrong", optionText: "B", isCorrect: false, sortOrder: 1 },
  ],
};
const attempt = { id: "attempt", userId: "student", status: "IN_PROGRESS", score: 1, answers: [] };
const exam = { id: "exam", title: "Exam", feedbackPolicy: "AFTER_SUBMISSION", questions: [] };
let storedToken = "";

const fakePrisma = {
  platformSetting: { findUnique: async () => null },
  user: {
    findUnique: async ({ where }: any) =>
      users.find((u) => u.id === where.id || u.email === where.email) ?? null,
  },
  passwordResetToken: {
    updateMany: async () => ({ count: 0 }),
    create: async ({ data }: any) => {
      storedToken = data.token;
      return data;
    },
  },
  auditLog: { create: async () => ({}) },
  examAttempt: { findUnique: async () => ({ ...attempt, exam }) },
  studentAnswer: {
    findMany: async () => [{ question, selectedOptionId: "right", isCorrect: true, awardedMarks: 1 }],
  },
};

describe("Security regressions", () => {
  let server: Server;
  let baseUrl: string;
  let createSessionToken: (user: any) => string;

  before(async () => {
    (globalThis as any).prisma = fakePrisma;
    const { default: app } = await import("../../src/app.js");
    ({ createSessionToken } = await import("../../src/common/utils/session-token.js"));
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  });

  after(() => {
    server?.closeAllConnections();
    server?.close();
    delete (globalThis as any).prisma;
  });

  beforeEach(() => {
    attempt.status = "IN_PROGRESS";
    exam.feedbackPolicy = "AFTER_SUBMISSION";
    storedToken = "";
  });

  const forgotPassword = async (email: string) => {
    const res = await fetch(`${baseUrl}/auth/forgot-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    return { status: res.status, body: await res.text() };
  };

  const getResults = async (userId: string) => {
    const user = users.find((u) => u.id === userId)!;
    const token = createSessionToken(user);
    const res = await fetch(`${baseUrl}/exams/attempts/attempt`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const text = await res.text();
    return { status: res.status, text, data: JSON.parse(text).data };
  };

  it("never exposes the reset token in the response or logs", async () => {
    const lines: string[] = [];
    const record = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
    const spies = (["log", "warn", "error"] as const).map((m) => mock.method(console, m, record));
    let known;
    try {
      known = await forgotPassword("admin@example.com");
    } finally {
      spies.forEach((s) => s.mock.restore());
    }

    assert.equal(known.status, 200);
    assert.match(storedToken, /^[0-9a-f]{64}$/, "a token should still be created");
    assert.ok(!known.body.includes(storedToken));
    assert.ok(!lines.join("\n").includes(storedToken));
    assert.deepEqual(known, await forgotPassword("nobody@example.com"));
  });

  it("hides the answer key from a student while the exam is in progress", async () => {
    const res = await getResults("student");
    assert.equal(res.status, 409);
    assert.ok(!res.text.includes("correctOptionId"));
    assert.ok(!res.text.includes("SECRET-EXPLANATION"));
  });

  it("returns the review to the student after submission, but not to other students", async () => {
    attempt.status = "COMPLETED";
    const own = await getResults("student");
    assert.equal(own.status, 200);
    assert.equal(own.data.review[0].correctOptionId, "right");
    assert.equal((await getResults("other")).status, 403);
  });

  it("applies AFTER_EXAM_CLOSES to students while still returning their score", async () => {
    attempt.status = "COMPLETED";
    exam.feedbackPolicy = "AFTER_EXAM_CLOSES";
    const student = await getResults("student");
    assert.equal(student.status, 200);
    assert.equal(student.data.score, 1);
    assert.equal(student.data.correctAnswers, 1);
    assert.equal(student.data.review, null);
    assert.equal(student.data.results, null);
    assert.ok(!student.text.includes("SECRET-EXPLANATION"));
    assert.equal((await getResults("admin")).data.review.length, 1);
  });

  const run = (args: string[], env: Record<string, string>) =>
    spawnSync(process.execPath, ["--import", "tsx", ...args], {
      env: { ...process.env, ...env },
      encoding: "utf8",
      timeout: 20_000,
    });

  it("refuses to start in production with a missing or published JWT secret", () => {
    const start = (JWT_SECRET: string) =>
      run(["src/config/env.ts"], { NODE_ENV: "production", JWT_SECRET }).status;
    assert.equal(start(""), 1);
    assert.equal(start("default_development_jwt_secret"), 1);
    assert.equal(start("super_secret_jwt_key_change_in_production"), 1);
    assert.equal(start("a-private-secret-that-is-not-in-the-repo"), 0);
  });

  it("refuses to create an admin with a missing, published or short password", () => {
    for (const password of [[], ["AdminPassword@123"], ["short"]]) {
      const res = run(["scripts/create-admin.ts", "new.admin@example.com", ...password], {});
      assert.equal(res.status, 1);
      assert.match(res.stderr, /Invalid password/);
    }
  });
});
