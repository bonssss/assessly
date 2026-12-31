import { after, before, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";

Object.assign(process.env, {
  NODE_ENV: "development",
  JWT_SECRET: "unit-test-secret",
  DATABASE_URL: "postgresql://test:test@127.0.0.1:1/test",
  FREE_TRIAL_QUOTA: "5",
});

let row: any;
let audits: any[];
let studentQuotas: number[];
let createdQuota: number | undefined;
let tableMissing: boolean;

const attempt = (percent: number) => ({
  status: "COMPLETED",
  score: percent,
  answers: [{ question: { marks: 100 } }],
});

const fakePrisma: any = {
  platformSetting: {
    findUnique: async () => {
      if (tableMissing) {
        throw new Prisma.PrismaClientKnownRequestError("missing", { code: "P2021", clientVersion: "test" });
      }
      return row;
    },
    upsert: async ({ create, update }: any) => {
      const changes = Object.entries(row ? update : create).filter(([, value]) => value !== undefined);
      row = { freeTrialQuota: null, passMarkPercentage: null, ...row, ...Object.fromEntries(changes) };
    },
  },
  paymentSetting: { findMany: async () => [] },
  trialUsage: {
    updateMany: async ({ data }: any) => { studentQuotas = studentQuotas.map(() => data.quotaLimit); },
    create: async ({ data }: any) => { createdQuota = data.quotaLimit; },
    findUnique: async () => null,
  },
  auditLog: { create: async ({ data }: any) => audits.push(data) },
  user: { findUnique: async () => null, create: async ({ data }: any) => ({ id: "new", ...data }) },
  userDepartment: { createMany: async () => ({}) },
  entitlement: { findMany: async () => [] },
  department: {
    findMany: async () => [
      {
        id: "d", code: "D", name: "D", _count: { students: 1, questions: 1, exams: 1 },
        exams: [{ questions: [], attempts: [attempt(55), attempt(65)] }],
      },
    ],
  },
  $transaction: async (work: any) => work(fakePrisma),
};

describe("Platform settings", () => {
  let adminService: any;
  let authService: any;
  let entitlementService: any;
  const admin = { id: "admin", role: "ADMIN" };
  const register = () =>
    authService.register({ fullName: "New", email: "new@example.com", password: "password", departmentIds: ["d"] });

  before(async () => {
    (globalThis as any).prisma = fakePrisma;
    ({ adminService } = await import("../../src/modules/admin/admin.service.js"));
    ({ authService } = await import("../../src/modules/auth/auth.service.js"));
    ({ entitlementService } = await import("../../src/modules/entitlements/entitlement.service.js"));
  });

  after(() => { delete (globalThis as any).prisma; });

  beforeEach(() => {
    row = null;
    audits = [];
    studentQuotas = [5, 5];
    createdQuota = undefined;
    tableMissing = false;
  });

  it("uses the defaults until an admin changes them", async () => {
    const settings = await adminService.getSettings();
    assert.equal(settings.freeTrialQuestions, 5);
    assert.equal(settings.passMarkPercentage, 50);
  });

  it("keeps the trial quota, and gives it to current and new students", async () => {
    const saved = await adminService.updateSettings(admin, { freeTrialQuestions: 0 });
    assert.equal(saved.freeTrialQuestions, 0);
    assert.equal(saved.passMarkPercentage, 50);
    assert.deepEqual(studentQuotas, [0, 0]);
    await register();
    assert.equal(createdQuota, 0);
    assert.deepEqual(audits[0].metadata, { previousQuota: 5, newQuota: 0 });
  });

  it("keeps the pass mark and uses it for pass rates and students", async () => {
    assert.equal((await adminService.getDepartmentReports())[0].passRate, 100);
    const saved = await adminService.updateSettings(admin, { passMarkPercentage: 60 });
    assert.equal(saved.passMarkPercentage, 60);
    assert.deepEqual(studentQuotas, [5, 5], "changing the pass mark must not touch quotas");
    assert.equal((await adminService.getDepartmentReports())[0].passRate, 50);
    assert.equal((await entitlementService.getStatus("student")).passMarkPercentage, 60);
    assert.equal(audits[0].action, "PASS_MARK_UPDATED");
    assert.deepEqual(audits[0].metadata, { previousPassMark: 50, newPassMark: 60 });
  });

  it("still registers students if the table has not been created yet", async () => {
    tableMissing = true;
    const warn = mock.method(console, "warn", () => {});
    await register();
    warn.mock.restore();
    assert.equal(createdQuota, 5);
    assert.equal(warn.mock.callCount(), 1);
  });
});
