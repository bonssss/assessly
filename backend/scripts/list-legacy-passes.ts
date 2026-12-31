/**
 * Read-only report: active department passes that were approved without a department and
 * therefore unlock every department. Changes nothing.
 *
 * Usage: npm run passes:report
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function listLegacyPasses() {
  const passes = await prisma.entitlement.findMany({
    where: {
      status: "ACTIVE",
      departmentId: null,
      package: { scope: { not: "ALL_DEPARTMENTS" } },
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    },
    select: {
      id: true,
      startsAt: true,
      expiresAt: true,
      package: { select: { name: true } },
      user: {
        select: {
          email: true,
          enrollments: {
            where: { status: "ACTIVE" },
            select: { department: { select: { code: true } } },
          },
        },
      },
    },
    orderBy: { startsAt: "asc" },
  });

  console.log(`${passes.length} active department pass(es) currently unlock every department.`);
  if (passes.length === 0) return;

  console.table(
    passes.map((pass) => ({
      entitlementId: pass.id,
      student: pass.user.email,
      package: pass.package.name,
      started: pass.startsAt.toISOString().slice(0, 10),
      expires: pass.expiresAt?.toISOString().slice(0, 10) ?? "never",
      enrolledIn: pass.user.enrollments.map((e) => e.department.code).join(", ") || "none",
    }))
  );
}

listLegacyPasses()
  .catch((err) => {
    console.error("Could not list passes:", err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
