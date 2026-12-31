import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

// Runs the real Express app against an in-memory Prisma stand-in: no database, no email.
Object.assign(process.env, {
  NODE_ENV: "development",
  JWT_SECRET: "unit-test-secret",
  DATABASE_URL: "postgresql://test:test@127.0.0.1:1/test",
  STORAGE_DRIVER: "local",
});

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [Q1, Q2, RIGHT1, WRONG1, RIGHT2, WRONG2] = [1, 2, 11, 12, 21, 22].map(id);
const makeQuestion = (questionId: string, right: string, wrong: string) => ({
  id: questionId,
  body: "Question?",
  marks: 1,
  explanation: null,
  options: [
    { id: right, optionText: "A", isCorrect: true, sortOrder: 0 },
    { id: wrong, optionText: "B", isCorrect: false, sortOrder: 1 },
  ],
});
const questions = [makeQuestion(Q1, RIGHT1, WRONG1), makeQuestion(Q2, RIGHT2, WRONG2)];
const exam = { id: "exam", title: "Exam", feedbackPolicy: "AFTER_SUBMISSION", questions: [] };

let attempt: any;
let answers: any[];

const fakePrisma: any = {
  platformSetting: { findUnique: async () => null },
  user: {
    findUnique: async ({ where }: any) => ({ id: where.id, email: "s@example.com", fullName: "S", role: "STUDENT", status: "ACTIVE", passwordHash: "hash" }),
  },
  examAttempt: {
    findUnique: async () => ({ ...attempt, exam }),
    findMany: async ({ where }: any) =>
      attempt.status === "IN_PROGRESS" && attempt.deadlineAt < where.deadlineAt.lt ? [{ ...attempt }] : [],
    updateMany: async ({ where, data }: any) => {
      if (attempt.status !== where.status) return { count: 0 };
      Object.assign(attempt, data);
      return { count: 1 };
    },
    update: async ({ data }: any) => Object.assign(attempt, data),
  },
  studentAnswer: {
    findMany: async ({ where }: any) =>
      answers
        .filter((a) => !where.questionId || where.questionId.in.includes(a.questionId))
        .filter((a) => !where.selectedOptionId || a.selectedOptionId !== null)
        .map((a) => ({ ...a, question: questions.find((q) => q.id === a.questionId) })),
    update: async ({ where, data }: any) => Object.assign(answers.find((a) => a.id === where.id), data),
    deleteMany: async () => { answers = []; },
    createMany: async ({ data }: any) => { answers = data; },
  },
  $transaction: async (work: any) => work(fakePrisma),
};

describe("Saving answers during an exam", () => {
  let server: Server;
  let baseUrl: string;
  let createSessionToken: (user: any) => string;
  let examService: any;

  before(async () => {
    (globalThis as any).prisma = fakePrisma;
    const { default: app } = await import("../../src/app.js");
    ({ createSessionToken } = await import("../../src/common/utils/session-token.js"));
    ({ examService } = await import("../../src/modules/exams/exam.service.js"));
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
    attempt = { id: "attempt", userId: "student", status: "IN_PROGRESS", score: 0, deadlineAt: new Date(Date.now() + 60_000) };
    answers = [Q1, Q2].map((questionId) => ({ id: `row-${questionId}`, questionId, selectedOptionId: null }));
  });

  const send = async (method: string, path: string, selections: Record<string, string | null>, userId = "student") => {
    const res = await fetch(`${baseUrl}/exams/attempts/attempt/${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${createSessionToken({ id: userId, email: "s@example.com", role: "STUDENT", passwordHash: "hash" })}`,
      },
      body: JSON.stringify({
        answers: Object.entries(selections).map(([questionId, selectedOptionId]) => ({ questionId, selectedOptionId })),
      }),
    });
    return { status: res.status, headers: res.headers, body: (await res.json()) as any };
  };
  const save = (selections: Record<string, string | null>, userId?: string) => send("PUT", "answers", selections, userId);
  const submit = (selections: Record<string, string | null>) => send("POST", "submit", selections);
  const expire = () => { attempt.deadlineAt = new Date(Date.now() - 31_000); };
  const selected = () => answers.map((a) => a.selectedOptionId);

  it("saves only the answers sent, without revealing whether they are correct", async () => {
    const first = await save({ [Q1]: RIGHT1 });
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.data, { attemptId: "attempt", saved: 1 });
    await save({ [Q2]: WRONG2 });
    assert.deepEqual(selected(), [RIGHT1, WRONG2]);
    assert.equal(attempt.status, "IN_PROGRESS");
  });

  it("grades the saved answers when the student never comes back", async () => {
    await save({ [Q1]: RIGHT1, [Q2]: WRONG2 });
    expire();
    assert.equal(await examService.closeExpiredAttempts(), 1);
    assert.equal(attempt.status, "TIMED_OUT");
    assert.equal(attempt.score, 1);
    assert.equal(await examService.closeExpiredAttempts(), 0);
  });

  it("ignores answers sent after the deadline and grades the saved ones", async () => {
    await save({ [Q1]: RIGHT1 });
    expire();
    assert.equal((await save({ [Q2]: RIGHT2 })).status, 409);
    const res = await submit({ [Q1]: RIGHT1, [Q2]: RIGHT2 });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.status, "TIMED_OUT");
    assert.equal(res.body.data.score, 1);
  });

  it("uses submitted answers over saved ones, and keeps saved ones left out", async () => {
    await save({ [Q1]: WRONG1, [Q2]: RIGHT2 });
    const res = await submit({ [Q1]: RIGHT1 });
    assert.equal(res.body.data.status, "COMPLETED");
    assert.equal(res.body.data.score, 2);
  });

  it("refuses saves from another student and after submission", async () => {
    assert.equal((await save({ [Q1]: RIGHT1 }, "other")).status, 403);
    await submit({ [Q1]: WRONG1 });
    assert.equal((await save({ [Q1]: RIGHT1 })).status, 409);
    assert.equal((await submit({ [Q1]: RIGHT1 })).status, 409);
    assert.deepEqual(selected(), [WRONG1, null]);
  });

  it("ignores options that do not belong to the question", async () => {
    assert.equal((await save({ [Q1]: RIGHT2 })).body.data.saved, 0);
    assert.deepEqual(selected(), [null, null]);
    assert.equal((await submit({ [Q1]: id(99) })).status, 200);
    assert.deepEqual(selected(), [null, null]);
  });

  it("limits saves per student, not by the shared per-IP limits", async () => {
    const res = await save({ [Q1]: RIGHT1 }, "student");
    assert.match(res.headers.get("ratelimit") ?? "", /limit=600/);
    const other = await save({ [Q1]: RIGHT1 }, "first-seen-student");
    assert.match(other.headers.get("ratelimit") ?? "", /remaining=599/);
  });
});
