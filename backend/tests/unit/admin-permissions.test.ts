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

type Role = "STUDENT" | "ADMIN" | "SUPER_ADMIN";
const roles: Record<string, Role> = {
  student: "STUDENT",
  admin: "ADMIN",
  admin2: "ADMIN",
  super: "SUPER_ADMIN",
  super2: "SUPER_ADMIN",
};

let suspended: string[];
let audits: Array<{ actorId: string; action: string; metadata: Record<string, unknown> }>;
let account: { id: string; method: string; accountDetails: string; instructions: string };
let entitlements: number;

const fakePrisma: any = {
  user: {
    findUnique: ({ where }: any) =>
      Promise.resolve({ id: where.id, email: where.id, role: roles[where.id], status: "ACTIVE", passwordHash: "hash" }),
    update: ({ where }: any) => {
      suspended.push(where.id);
      return Promise.resolve({ id: where.id });
    },
  },
  auditLog: { create: ({ data }: any) => Promise.resolve(audits.push(data)) },
  paymentSetting: {
    findFirst: () => Promise.resolve({ ...account }),
    findMany: () => Promise.resolve([account]),
    update: ({ data }: any) => Promise.resolve(Object.assign(account, data)),
    create: ({ data }: any) => Promise.resolve({ id: "new", ...data }),
  },
  platformSetting: {
    findUnique: () => Promise.resolve(null),
    upsert: () => Promise.resolve({}),
  },
  trialUsage: { updateMany: () => Promise.resolve({ count: 1 }) },
  payment: {
    // Both admins read the payment while it is still pending
    findUnique: () =>
      Promise.resolve({ id: "p", status: "PENDING", userId: "student", amount: 1, package: { id: "all", scope: "ALL_DEPARTMENTS" } }),
    // ...but another admin has already decided by the time this one writes
    updateMany: ({ where }: any) => {
      assert.equal(where.status, "PENDING");
      return Promise.resolve({ count: 0 });
    },
  },
  entitlement: { create: () => Promise.resolve(entitlements++) },
  $transaction: (work: any) => work(fakePrisma),
};

describe("Admin permissions", () => {
  let server: Server;
  let call: (method: string, path: string, userId: string, body: unknown) => Promise<number>;

  before(async () => {
    (globalThis as any).prisma = fakePrisma;
    const { default: app } = await import("../../src/app.js");
    const { createSessionToken } = await import("../../src/common/utils/session-token.js");
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const { port } = server.address() as AddressInfo;
    call = async (method, path, userId, body) => {
      const token = createSessionToken({ id: userId, email: "", role: roles[userId], passwordHash: "hash" });
      const res = await fetch(`http://127.0.0.1:${port}/api/v1${path}`, {
        method,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      return res.status;
    };
  });

  after(() => {
    server?.closeAllConnections();
    server?.close();
    delete (globalThis as any).prisma;
  });

  beforeEach(() => {
    suspended = [];
    audits = [];
    entitlements = 0;
    account = { id: "s", method: "TELEBIRR", accountDetails: "0911111111", instructions: "Pay 0911111111" };
  });

  it("lets admins suspend students only, and super admins suspend anyone but themselves", async () => {
    const suspend = (actor: string, target: string) =>
      call("PATCH", `/admin/users/${target}/status`, actor, { status: "SUSPENDED" });
    assert.equal(await suspend("admin", "super"), 403);
    assert.equal(await suspend("admin", "admin2"), 403);
    assert.equal(await suspend("super", "super"), 400);
    assert.deepEqual(suspended, []);

    assert.equal(await suspend("admin", "student"), 200);
    assert.equal(await suspend("super", "admin"), 200);
    assert.equal(await suspend("super", "super2"), 200);
    assert.deepEqual(suspended, ["student", "admin", "super2"]);
  });

  it("stops an admin from changing payout accounts through either endpoint", async () => {
    const setting = { method: "TELEBIRR", displayName: "Mine", accountDetails: "0999999999" };
    for (const change of [{ telebirrNumber: "0999999999" }, { cbeInstructions: "Pay me" }]) {
      assert.equal(await call("PATCH", "/admin/settings", "admin", change), 403);
      assert.equal(await call("POST", "/admin/settings", "admin", change), 403);
    }
    assert.equal(await call("POST", "/payments/admin/settings", "admin", setting), 403);
    assert.equal(account.accountDetails, "0911111111");
    assert.equal(audits.length, 0);
  });

  it("records who changed a payout account, with the old and new values", async () => {
    assert.equal(await call("PATCH", "/admin/settings", "super", { telebirrNumber: "0922222222" }), 200);
    assert.equal(account.instructions, "Pay 0922222222");
    assert.equal(audits.length, 1);
    assert.equal(audits[0].actorId, "super");
    assert.equal(audits[0].action, "PAYMENT_ACCOUNT_UPDATED");
    assert.equal(audits[0].metadata.previousAccount, "0911111111");
    assert.equal(audits[0].metadata.newAccount, "0922222222");
  });

  it("rejects invalid settings, and lets an admin change the trial quota with an audit entry", async () => {
    assert.equal(await call("PATCH", "/admin/settings", "super", { telebirrNumber: "" }), 400);
    assert.equal(await call("PATCH", "/admin/settings", "admin", { freeTrialQuestions: -1 }), 400);
    assert.equal(audits.length, 0);
    assert.equal(await call("PATCH", "/admin/settings", "admin", { freeTrialQuestions: 10 }), 200);
    assert.deepEqual(audits.map((a) => a.action), ["TRIAL_QUOTA_UPDATED"]);
  });

  it("refuses a decision when another admin has just processed the payment", async () => {
    assert.equal(await call("POST", "/payments/p/approve", "admin", {}), 409);
    assert.equal(await call("POST", "/payments/p/reject", "admin", { decisionNote: "blurry" }), 409);
    assert.equal(entitlements, 0);
    assert.equal(audits.length, 0);
  });
});
