import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

Object.assign(process.env, {
  NODE_ENV: "development",
  JWT_SECRET: "unit-test-secret",
  DATABASE_URL: "postgresql://test:test@127.0.0.1:1/test",
});

const OPTIONS = [
  { optionText: "A", isCorrect: true, sortOrder: 0 },
  { optionText: "B", isCorrect: false, sortOrder: 1 },
];
const SWAPPED = [
  { optionText: "A", isCorrect: false },
  { optionText: "B", isCorrect: true },
];

let questions: any[];
let links: Array<{ examId: string; questionId: string }>;
let uses: number;
let listedWhere: any;
const find = (id: string) => questions.find((q) => q.id === id);

const fakePrisma: any = {
  $queryRaw: async () => [],
  question: {
    findUnique: async ({ where }: any) => structuredClone(find(where.id)) ?? null,
    create: async ({ data }: any) => {
      const created = { ...data, id: `q${questions.length + 1}`, options: data.options.create };
      questions.push(created);
      return created;
    },
    update: async ({ where, data }: any) => {
      const { version, ...fields } = data;
      const question = Object.assign(find(where.id), fields);
      if (version) question.version += version.increment;
      return question;
    },
    delete: async ({ where }: any) => { questions = questions.filter((q) => q.id !== where.id); },
    count: async ({ where }: any) => { listedWhere = where; return 0; },
    findMany: async () => [],
  },
  questionOption: {
    deleteMany: async ({ where }: any) => { find(where.questionId).options = []; },
    createMany: async ({ data }: any) => { find(data[0].questionId).options = data; },
  },
  studentAnswer: { count: async () => uses },
  examQuestion: {
    deleteMany: async ({ where }: any) => { links = links.filter((l) => l.questionId !== where.questionId); },
    updateMany: async ({ where, data }: any) =>
      links.filter((l) => l.questionId === where.questionId).forEach((l) => Object.assign(l, data)),
  },
  $transaction: async (work: any) => work(fakePrisma),
};

describe("Changing questions students have been given", () => {
  let service: any;

  before(async () => {
    (globalThis as any).prisma = fakePrisma;
    ({ questionService: service } = await import("../../src/modules/questions/question.service.js"));
  });

  after(() => { delete (globalThis as any).prisma; });

  beforeEach(() => {
    questions = [
      { id: "q1", departmentId: "d", type: "SINGLE_CHOICE", topic: "T", body: "Question?", difficulty: "EASY", marks: 1, explanation: null, status: "PUBLISHED", version: 1, options: structuredClone(OPTIONS) },
    ];
    links = [{ examId: "e", questionId: "q1" }];
    uses = 3;
  });

  it("keeps the old version for past results and puts a new one in the exam", async () => {
    for (const change of [{ options: SWAPPED }, { marks: 5 }, { body: "New question?" }]) {
      const original = structuredClone(find("q1"));
      const next = await service.updateQuestion("q1", change);
      assert.notEqual(next.id, "q1");
      assert.equal(next.version, 2);
      assert.equal(next.status, "PUBLISHED");
      assert.deepEqual(find("q1"), { ...original, status: "ARCHIVED" });
      assert.deepEqual(links, [{ examId: "e", questionId: next.id }]);

      questions = [original];
      links = [{ examId: "e", questionId: "q1" }];
    }
  });

  it("does not create a version when the content stays the same", async () => {
    const same = { body: "Question?", marks: 1, options: OPTIONS, topic: "New topic", explanation: "Because" };
    const updated = await service.updateQuestion("q1", same);
    assert.equal(updated.id, "q1");
    assert.equal(updated.explanation, "Because");
    assert.equal(questions.length, 1);
    assert.deepEqual(find("q1").options, OPTIONS);
  });

  it("refuses to change the content of an archived version", async () => {
    await service.updateQuestion("q1", { options: SWAPPED });
    await assert.rejects(service.updateQuestion("q1", { body: "Other question?" }), { statusCode: 409 });
    assert.equal(questions.length, 2);
  });

  it("archives a used question on delete and takes it out of exams", async () => {
    assert.deepEqual(await service.deleteQuestion("q1"), { archived: true });
    assert.equal(find("q1").status, "ARCHIVED");
    assert.deepEqual(links, []);
  });

  it("still edits in place and really deletes questions nobody has been given", async () => {
    uses = 0;
    const updated = await service.updateQuestion("q1", { options: SWAPPED });
    assert.equal(updated.id, "q1");
    assert.equal(updated.options[1].isCorrect, true);
    assert.deepEqual(await service.deleteQuestion("q1"), { archived: false });
    assert.deepEqual(questions, []);
  });

  it("leaves archived questions out of the admin list unless asked for", async () => {
    await service.listQuestionsForAdmin({ page: 1, limit: 20 });
    assert.deepEqual(listedWhere.status, { not: "ARCHIVED" });
    await service.listQuestionsForAdmin({ page: 1, limit: 20, status: "ARCHIVED" });
    assert.equal(listedWhere.status, "ARCHIVED");
  });
});
