import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

Object.assign(process.env, {
  NODE_ENV: "development",
  JWT_SECRET: "unit-test-secret",
  DATABASE_URL: "postgresql://test:test@127.0.0.1:1/test",
  EMAIL_USER: "",
  EMAIL_PASS: "",
});

let exam: any;
let attempts: number;
let audit: any[];
let runningExam: boolean;
const fakePrisma: any = {
  $queryRaw: async () => [],
  $transaction: async (work: any) => work(fakePrisma),
  auditLog: { create: async ({ data }: any) => { audit.push(data); } },
  exam: {
    findUnique: async () => exam,
    update: async ({ data }: any) => Object.assign(exam, data),
    delete: async () => { exam = null; },
  },
  examAttempt: { count: async () => attempts },
  examQuestion: { deleteMany: async () => {}, createMany: async () => assert.fail("linked") },
  question: {
    findMany: async () => [],
    findUnique: async () => ({ id: "q", status: "PUBLISHED", departmentId: "d", options: [] }),
  },
  user: { findUnique: async () => ({ role: "STUDENT" }) },
  userDepartment: { findUnique: async () => ({ status: "ACTIVE" }) },
  studentAnswer: { findFirst: async () => (runningExam ? { id: "a" } : null) },
};

describe("Exams, practice and imports", () => {
  let exams: any;
  let practice: any;

  before(async () => {
    (globalThis as any).prisma = fakePrisma;
    ({ examService: exams } = await import("../../src/modules/exams/exam.service.js"));
    ({ practiceSessionService: practice } = await import("../../src/modules/questions/practice-session.service.js"));
  });
  after(() => { delete (globalThis as any).prisma; });
  beforeEach(() => {
    exam = { id: "e", title: "Mock", departmentId: "d", status: "PUBLISHED" };
    attempts = 0;
    audit = [];
    runningExam = false;
  });

  it("archives an exam students have taken and deletes one nobody has", async () => {
    attempts = 2;
    assert.deepEqual(await exams.deleteExam("admin", "e"), { archived: true });
    assert.equal(exam.status, "ARCHIVED");
    attempts = 0;
    assert.deepEqual(await exams.deleteExam("admin", "e"), { archived: false });
    assert.equal(exam, null);
    assert.deepEqual(audit.map((log) => log.action), ["EXAM_ARCHIVED", "EXAM_DELETED"]);
  });

  it("refuses questions from another department when an exam is edited", async () => {
    await assert.rejects(exams.updateExam("e", { questionIds: ["other"] }), { statusCode: 400 });
  });

  it("does not reveal the answer to a question in an exam being taken", async () => {
    runningExam = true;
    await assert.rejects(practice.submitPracticeAnswer("s", "q", { selectedOptionId: "o" }), { statusCode: 409 });
  });
});

describe("Email text", () => {
  it("escapes names", async () => {
    const { escapeHtml } = await import("../../src/common/utils/html.js");
    assert.equal(escapeHtml(`<a href="x">A & 'B'</a>`), "&lt;a href=&quot;x&quot;&gt;A &amp; &#39;B&#39;&lt;/a&gt;");
  });
});
