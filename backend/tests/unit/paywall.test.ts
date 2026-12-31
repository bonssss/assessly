import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

Object.assign(process.env, {
  NODE_ENV: "development",
  JWT_SECRET: "unit-test-secret",
  DATABASE_URL: "postgresql://test:test@127.0.0.1:1/test",
  STORAGE_DRIVER: "local",
});

const question = { id: "q1", body: "Question?", marks: 1, status: "PUBLISHED", departmentId: "dept-a", options: [{ id: "o1", isCorrect: true }] };
const exam = { id: "exam", title: "Exam", status: "PUBLISHED", departmentId: "dept-a", durationMinutes: 60, questions: [{ question, marks: 1 }] };

let db: {
  trial: { usedCount: number; quotaLimit: number };
  attempts: any[];
  entitlements: any[];
  payment: any;
};

const fakePrisma: any = {
  platformSetting: { findUnique: async () => null },
  exam: { findUnique: async () => exam },
  question: { findUnique: async () => question, findMany: async () => [question] },
  user: { findUnique: async () => ({ role: "STUDENT" }) },
  userDepartment: {
    findUnique: async ({ where }: any) =>
      where.userId_departmentId.departmentId === "dept-a"
        ? { status: "ACTIVE", department: { status: "ACTIVE" } }
        : null,
  },
  entitlement: {
    findFirst: async () => db.entitlements[0] ?? null,
    create: async ({ data }: any) => (db.entitlements.push(data), data),
  },
  trialUsage: { upsert: async () => (db.trial.usedCount++, { ...db.trial }) },
  examAttempt: {
    findFirst: async () => db.attempts.find((a) => a.status === "IN_PROGRESS") ?? null,
    create: async ({ data }: any) => {
      const attempt = { ...data, id: `attempt-${db.attempts.length + 1}` };
      db.attempts.push(attempt);
      return attempt;
    },
  },
  studentAnswer: { findFirst: async () => null,
    findMany: async () => [{ question, selectedOptionId: null }],
    create: async () => ({}),
  },
  package: { findUnique: async ({ where }: any) => ({ id: where.id, scope: where.id, status: "PUBLISHED", price: 1 }) },
  payment: { findUnique: async () => db.payment, updateMany: async () => ({ count: 1 }), findUniqueOrThrow: async () => db.payment },
  auditLog: { create: async () => ({}) },
  // Restores the previous state on failure, like a real rollback
  $transaction: async (work: any) => {
    const snapshot = structuredClone(db);
    try {
      return await work(fakePrisma);
    } catch (error) {
      db = snapshot;
      throw error;
    }
  },
};

describe("Paywall", () => {
  let examService: any;
  let questionService: any;
  let paymentService: any;

  before(async () => {
    (globalThis as any).prisma = fakePrisma;
    ({ examService } = await import("../../src/modules/exams/exam.service.js"));
    ({ questionService } = await import("../../src/modules/questions/question.service.js"));
    ({ paymentService } = await import("../../src/modules/payments/payment.service.js"));
  });

  after(() => {
    delete (globalThis as any).prisma;
  });

  beforeEach(() => {
    db = { trial: { usedCount: 0, quotaLimit: 5 }, attempts: [], entitlements: [], payment: null };
  });

  it("charges one credit for a new exam and nothing for resuming it", async () => {
    const first = await examService.startExamAttempt("student", "exam");
    const resumed = await examService.startExamAttempt("student", "exam");
    assert.equal(resumed.attemptId, first.attemptId);
    assert.equal(db.trial.usedCount, 1);
    assert.equal(db.attempts.length, 1);
  });

  it("blocks exams and practice once credits run out, without changing anything", async () => {
    db.trial.usedCount = 5;
    const paywall = { code: "PAYWALL_REQUIRED" };
    await assert.rejects(examService.startExamAttempt("student", "exam"), paywall);
    await assert.rejects(
      questionService.submitPracticeAnswer("student", "q1", { selectedOptionId: "o1" }),
      paywall
    );
    assert.equal(db.trial.usedCount, 5);
    assert.equal(db.attempts.length, 0);
  });

  it("does not use credits when the student has an active pass", async () => {
    db.entitlements.push({ departmentId: "dept-a" });
    await examService.startExamAttempt("student", "exam");
    const answer = await questionService.submitPracticeAnswer("student", "q1", { selectedOptionId: "o1" });
    assert.equal(answer.trialRemaining, null);
    assert.equal(db.trial.usedCount, 0);
  });

  it("requires an enrolled department when buying a department pass", async () => {
    const submit = (departmentId?: string) =>
      paymentService.submitPayment(
        "student",
        { packageId: "DEPARTMENT", departmentId, channel: "CBE", transactionRef: "TX1" },
        { originalname: "r.png" }
      );
    await assert.rejects(submit(), /Choose the department/);
    await assert.rejects(submit("dept-b"), /enrolled in/);
  });

  it("limits an approved department pass to the chosen department", async () => {
    db.payment = { id: "p", userId: "student", status: "PENDING", amount: 399, departmentId: "dept-a", package: { id: "pkg", scope: "DEPARTMENT" } };
    await paymentService.approvePayment("admin", "p");
    assert.equal(db.entitlements[0].departmentId, "dept-a");

    db.payment = { ...db.payment, departmentId: null, package: { id: "all", scope: "ALL_DEPARTMENTS" } };
    await paymentService.approvePayment("admin", "p");
    assert.equal(db.entitlements[1].departmentId, null);
  });

  it("refuses to approve a department pass that has no department", async () => {
    db.payment = { id: "p", userId: "student", status: "PENDING", amount: 399, departmentId: null, package: { id: "pkg", scope: "DEPARTMENT" } };
    await assert.rejects(paymentService.approvePayment("admin", "p"), /no department/);
    assert.equal(db.entitlements.length, 0);
  });
});
