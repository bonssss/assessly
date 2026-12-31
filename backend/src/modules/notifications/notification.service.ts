import prisma from "../../prisma.js";
import type { AuthenticatedUser } from "../../common/types/index.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const RECENT_MS = 30 * DAY_MS;
const EXPIRY_WARNING_MS = 7 * DAY_MS;
const MAX_ITEMS = 20;

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  createdAt: Date;
  target: "payments" | "exams" | "resources" | "admin-payments";
}

/** Built from existing records, so nothing extra has to be stored or kept in sync. */
export class NotificationService {
  async list(user: AuthenticatedUser, now = new Date()): Promise<NotificationItem[]> {
    const items =
      user.role === "STUDENT" ? await this.forStudent(user.id, now) : await this.forAdmin();
    return items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, MAX_ITEMS);
  }

  private async forAdmin(): Promise<NotificationItem[]> {
    const pending = await prisma.payment.findMany({
      where: { status: "PENDING" },
      select: {
        id: true,
        createdAt: true,
        user: { select: { fullName: true } },
        package: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: MAX_ITEMS,
    });
    return pending.map((payment) => ({
      id: `payment-${payment.id}`,
      title: "Payment to review",
      body: `${payment.user.fullName} · ${payment.package.name}`,
      createdAt: payment.createdAt,
      target: "admin-payments",
    }));
  }

  private async forStudent(userId: string, now: Date): Promise<NotificationItem[]> {
    const since = new Date(now.getTime() - RECENT_MS);
    const enrollments = await prisma.userDepartment.findMany({
      where: { userId, status: "ACTIVE" },
      select: { departmentId: true },
    });
    const published = {
      status: "PUBLISHED" as const,
      departmentId: { in: enrollments.map((enrollment) => enrollment.departmentId) },
      createdAt: { gte: since },
    };
    const newest = { orderBy: { createdAt: "desc" as const }, take: MAX_ITEMS };

    const [payments, expiring, exams, resources] = await Promise.all([
      prisma.payment.findMany({
        where: { userId, status: { not: "PENDING" }, reviewedAt: { gte: since } },
        select: {
          id: true,
          status: true,
          decisionNote: true,
          reviewedAt: true,
          package: { select: { name: true } },
        },
        orderBy: { reviewedAt: "desc" },
        take: MAX_ITEMS,
      }),
      prisma.entitlement.findMany({
        where: {
          userId,
          status: "ACTIVE",
          expiresAt: { gt: now, lte: new Date(now.getTime() + EXPIRY_WARNING_MS) },
        },
        select: { id: true, expiresAt: true, package: { select: { name: true } } },
      }),
      prisma.exam.findMany({
        where: published,
        select: { id: true, title: true, createdAt: true },
        ...newest,
      }),
      prisma.resource.findMany({
        where: published,
        select: { id: true, title: true, createdAt: true },
        ...newest,
      }),
    ]);

    return [
      ...payments.map((payment): NotificationItem => ({
        id: `payment-${payment.id}`,
        title: payment.status === "APPROVED" ? "Payment approved" : "Payment rejected",
        body:
          payment.status === "APPROVED"
            ? `${payment.package.name} is now active.`
            : `${payment.package.name}: ${payment.decisionNote ?? "see your payments page"}`,
        createdAt: payment.reviewedAt!,
        target: "payments",
      })),
      ...expiring.map((pass): NotificationItem => ({
        id: `expiry-${pass.id}`,
        title: "Your pass ends soon",
        body: `${pass.package.name} ends on ${pass.expiresAt!.toISOString().slice(0, 10)}.`,
        createdAt: new Date(pass.expiresAt!.getTime() - EXPIRY_WARNING_MS),
        target: "payments",
      })),
      ...exams.map((exam): NotificationItem => ({
        id: `exam-${exam.id}`,
        title: "New exam",
        body: exam.title,
        createdAt: exam.createdAt,
        target: "exams",
      })),
      ...resources.map((resource): NotificationItem => ({
        id: `resource-${resource.id}`,
        title: "New resource",
        body: resource.title,
        createdAt: resource.createdAt,
        target: "resources",
      })),
    ];
  }
}

export const notificationService = new NotificationService();
