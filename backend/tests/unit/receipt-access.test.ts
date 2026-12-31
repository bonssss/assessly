import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { Prisma } from "@prisma/client";

Object.assign(process.env, {
  NODE_ENV: "development",
  JWT_SECRET: "unit-test-secret",
  DATABASE_URL: "postgresql://test:test@127.0.0.1:1/test",
  STORAGE_DRIVER: "local",
});

const payment = { userId: "owner", receiptKey: "receipts/r.png" };
const paymentFields = Object.keys(Prisma.PaymentScalarFieldEnum);

describe("Local receipt file access", () => {
  const originalCwd = process.cwd();
  let tempDir: string;
  let server: Server;
  let getReceipt: (userId: string) => Promise<Response>;

  before(async () => {
    (globalThis as any).prisma = {
      user: {
        findUnique: async ({ where }: any) => ({ id: where.id, role: "STUDENT", status: "ACTIVE" }),
      },
      payment: {
        findFirst: async ({ where }: any) => {
          for (const field of Object.keys(where)) {
            assert.ok(paymentFields.includes(field), `Payment has no field "${field}"`);
          }
          return Object.entries(where).every(([k, v]) => (payment as any)[k] === v) ? payment : null;
        },
      },
    };
    const { default: app } = await import("../../src/app.js");
    const { signToken } = await import("../../src/common/utils/jwt.js");

    // Receipts are read from <cwd>/uploads, so use a throwaway directory
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "assessly-receipts-"));
    fs.mkdirSync(path.join(tempDir, "uploads", "receipts"), { recursive: true });
    fs.writeFileSync(path.join(tempDir, "uploads", "receipts", "r.png"), "image");
    process.chdir(tempDir);

    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const { port } = server.address() as AddressInfo;
    getReceipt = (userId) =>
      fetch(`http://127.0.0.1:${port}/api/v1/payments/receipts/r.png`, {
        headers: { Authorization: `Bearer ${signToken({ userId, email: "", role: "STUDENT" })}` },
      });
  });

  after(() => {
    server?.closeAllConnections();
    server?.close();
    process.chdir(originalCwd);
    fs.rmSync(tempDir, { recursive: true, force: true });
    delete (globalThis as any).prisma;
  });

  it("lets a student open their own receipt but not another student's", async () => {
    const own = await getReceipt("owner");
    assert.equal(own.status, 200);
    assert.equal(await own.text(), "image");
    assert.equal((await getReceipt("stranger")).status, 404);
  });
});
