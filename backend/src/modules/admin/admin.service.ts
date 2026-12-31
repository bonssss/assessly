import type { Prisma } from "@prisma/client";
import { prisma } from "../../prisma.js";
import {
  NotFoundError,
  BadRequestError,
  ForbiddenError,
} from "../../common/errors/app-error.js";
import type {
  QueryAuditLogsInput,
  QueryUsersInput,
  UpdateUserRoleInput,
  UpdateUserStatusInput,
  UpdateSettingsInput,
} from "./admin.schema.js";
import type { AuthenticatedUser } from "../../common/types/index.js";

import { getPlatformSettings, PLATFORM_SETTINGS_ID } from "../settings/platform-settings.js";
import { adminAnalyticsService, computeAttemptPercentage, computeDepartmentStats } from "./admin-analytics.service.js";

interface PayoutAccountChange {
  method: "TELEBIRR" | "BANK_TRANSFER";
  displayName: string;
  account?: string;
  instructions?: string;
  defaultInstructions: (account: string) => string;
}

export class AdminService {
  constructor(
    private readonly analyticsService = adminAnalyticsService
  ) {}

  /**
   * System Overview & Real-Time Performance Analytics (FR-ADMIN, FR-AUD)
   */
  async getOverviewKPIs() {
    return this.analyticsService.getOverviewKPIs();
  }

  /**
   * Paginated Audit Logs (FR-AUD)
   */
  async listAuditLogs(query: QueryAuditLogsInput) {
    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const where: any = {};

    if (query.action) {
      where.action = { contains: query.action, mode: "insensitive" };
    }

    if (query.entityType) {
      where.entityType = query.entityType;
    }

    if (query.actorId) {
      where.actorId = query.actorId;
    }

    if (query.startDate || query.endDate) {
      where.createdAt = {};
      if (query.startDate) where.createdAt.gte = new Date(query.startDate);
      if (query.endDate) where.createdAt.lte = new Date(query.endDate);
    }

    const [total, logs] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          actor: {
            select: { id: true, fullName: true, email: true, role: true },
          },
        },
      }),
    ]);

    return {
      data: logs,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * List users with role filter, department enrollment, and search
   */
  async listUsers(query: QueryUsersInput) {
    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const where: any = {};

    if (query.role) {
      where.role = query.role;
    }

    if (query.q) {
      where.OR = [
        { fullName: { contains: query.q, mode: "insensitive" } },
        { email: { contains: query.q, mode: "insensitive" } },
      ];
    }

    if (query.departmentId) {
      where.enrollments = {
        some: { departmentId: query.departmentId },
      };
    }

    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          fullName: true,
          email: true,
          role: true,
          status: true,
          createdAt: true,
          enrollments: {
            include: {
              department: {
                select: { id: true, name: true, code: true },
              },
            },
          },
          trialUsage: {
            select: { usedCount: true, quotaLimit: true },
          },
          entitlements: {
            where: { status: "ACTIVE", expiresAt: { gt: new Date() } },
            select: { id: true, departmentId: true, expiresAt: true },
          },
        },
      }),
    ]);

    return {
      data: users.map((u) => ({
        id: u.id,
        fullName: u.fullName,
        email: u.email,
        role: u.role,
        status: u.status,
        createdAt: u.createdAt,
        departments: u.enrollments.map((ud) => ud.department),
        trialUsage: u.trialUsage,
        activeEntitlementsCount: u.entitlements.length,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Update user role (e.g., promote to ADMIN)
   */
  async updateUserRole(actor: AuthenticatedUser, targetUserId: string, data: UpdateUserRoleInput) {
    const target = await prisma.user.findUnique({
      where: { id: targetUserId },
    });

    if (!target) {
      throw new NotFoundError("Target user not found");
    }

    if (actor.id === targetUserId && data.role !== "SUPER_ADMIN" && target.role === "SUPER_ADMIN") {
      throw new BadRequestError("You cannot demote yourself from Super Admin");
    }

    const oldRole = target.role;
    const updated = await prisma.user.update({
      where: { id: targetUserId },
      data: { role: data.role },
      select: { id: true, fullName: true, email: true, role: true },
    });

    await prisma.auditLog.create({
      data: {
        actorId: actor.id,
        action: "ROLE_CHANGED",
        entityType: "USER",
        entityId: targetUserId,
        metadata: {
          targetEmail: target.email,
          previousRole: oldRole,
          newRole: data.role,
        },
      },
    });

    return updated;
  }

  /**
   * Activate or suspend user account
   */
  async updateUserStatus(actor: AuthenticatedUser, targetUserId: string, data: UpdateUserStatusInput) {
    const target = await prisma.user.findUnique({
      where: { id: targetUserId },
    });

    if (!target) {
      throw new NotFoundError("Target user not found");
    }

    if (actor.id === targetUserId && data.status !== "ACTIVE") {
      throw new BadRequestError("You cannot deactivate or suspend your own account");
    }

    if (actor.role !== "SUPER_ADMIN" && target.role !== "STUDENT") {
      throw new ForbiddenError("Only a Super Admin can change the status of an administrator");
    }

    const updated = await prisma.user.update({
      where: { id: targetUserId },
      data: { status: data.status },
      select: { id: true, fullName: true, email: true, role: true, status: true },
    });

    await prisma.auditLog.create({
      data: {
        actorId: actor.id,
        action: "USER_STATUS_UPDATED",
        entityType: "USER",
        entityId: targetUserId,
        metadata: {
          targetEmail: target.email,
          previousStatus: target.status,
          newStatus: data.status,
        },
      },
    });

    return updated;
  }

  /**
   * Platform Settings: Retrieve payment settings and policy thresholds
   */
  async getSettings() {
    const [settings, platform] = await Promise.all([
      prisma.paymentSetting.findMany({ orderBy: { createdAt: "asc" } }),
      getPlatformSettings(),
    ]);

    const telebirr = settings.find((s) => s.method === "TELEBIRR");
    const cbe = settings.find((s) => s.method === "BANK_TRANSFER");

    return {
      freeTrialQuestions: platform.freeTrialQuota,
      passMarkPercentage: platform.passMarkPercentage,
      telebirr: {
        accountNumber: telebirr?.accountDetails || "0911 234 567",
        displayName: telebirr?.displayName || "Assessly Telebirr",
        instructions: telebirr?.instructions || "Pay via Telebirr merchant/account and attach receipt.",
        active: telebirr?.active ?? true,
      },
      cbe: {
        accountNumber: cbe?.accountDetails || "1000 2345 6789 0",
        displayName: cbe?.displayName || "Commercial Bank of Ethiopia",
        instructions: cbe?.instructions || "Transfer to CBE account and attach screenshot/SMS confirmation.",
        active: cbe?.active ?? true,
      },
    };
  }

  /**
   * Platform Settings: Update payout accounts (Super Admin only), trial credits and the pass mark.
   * Every change is audited in the same transaction.
   */
  async updateSettings(actor: AuthenticatedUser, data: UpdateSettingsInput) {
    const changesTelebirr =
      data.telebirrNumber !== undefined || data.telebirrInstructions !== undefined;
    const changesCbe = data.cbeAccount !== undefined || data.cbeInstructions !== undefined;

    if ((changesTelebirr || changesCbe) && actor.role !== "SUPER_ADMIN") {
      throw new ForbiddenError("Only a Super Admin can change payment account details");
    }

    const previous = await getPlatformSettings();

    await prisma.$transaction(async (tx) => {
      if (data.freeTrialQuestions !== undefined || data.passMarkPercentage !== undefined) {
        const values = {
          freeTrialQuota: data.freeTrialQuestions,
          passMarkPercentage: data.passMarkPercentage,
        };
        await tx.platformSetting.upsert({
          where: { id: PLATFORM_SETTINGS_ID },
          create: { id: PLATFORM_SETTINGS_ID, ...values },
          update: values,
        });
      }

      if (data.passMarkPercentage !== undefined) {
        await tx.auditLog.create({
          data: {
            actorId: actor.id,
            action: "PASS_MARK_UPDATED",
            entityType: "SETTINGS",
            metadata: {
              previousPassMark: previous.passMarkPercentage,
              newPassMark: data.passMarkPercentage,
            },
          },
        });
      }

      if (changesTelebirr) {
        await this.savePayoutAccount(tx, actor.id, {
          method: "TELEBIRR",
          displayName: "Telebirr",
          account: data.telebirrNumber,
          instructions: data.telebirrInstructions,
          defaultInstructions: (account) =>
            `1. Open Telebirr app.\n2. Send money to merchant/phone ${account}.\n3. Take a screenshot of the confirmation receipt.\n4. Submit receipt image and transaction code here.`,
        });
      }

      if (changesCbe) {
        await this.savePayoutAccount(tx, actor.id, {
          method: "BANK_TRANSFER",
          displayName: "Commercial Bank of Ethiopia (CBE)",
          account: data.cbeAccount,
          instructions: data.cbeInstructions,
          defaultInstructions: (account) =>
            `1. Transfer to CBE account ${account}.\n2. Upload mobile banking transfer receipt or bank slip.\n3. Enter the transaction reference number.`,
        });
      }

      if (data.freeTrialQuestions !== undefined) {
        await tx.trialUsage.updateMany({ data: { quotaLimit: data.freeTrialQuestions } });
        await tx.auditLog.create({
          data: {
            actorId: actor.id,
            action: "TRIAL_QUOTA_UPDATED",
            entityType: "SETTINGS",
            metadata: { previousQuota: previous.freeTrialQuota, newQuota: data.freeTrialQuestions },
          },
        });
      }
    });

    return this.getSettings();
  }

  private async savePayoutAccount(
    tx: Prisma.TransactionClient,
    actorId: string,
    change: PayoutAccountChange
  ) {
    const existing = await tx.paymentSetting.findFirst({ where: { method: change.method } });
    const accountDetails = change.account ?? existing?.accountDetails;
    if (!accountDetails) {
      throw new BadRequestError(`Enter an account number for ${change.displayName}`);
    }

    let instructions = change.instructions ?? existing?.instructions ?? "";
    if (existing?.accountDetails && instructions.includes(existing.accountDetails)) {
      instructions = instructions.split(existing.accountDetails).join(accountDetails);
    }
    instructions ||= change.defaultInstructions(accountDetails);

    const saved = existing
      ? await tx.paymentSetting.update({
          where: { id: existing.id },
          data: { accountDetails, instructions },
        })
      : await tx.paymentSetting.create({
          data: {
            method: change.method,
            displayName: change.displayName,
            accountDetails,
            instructions,
            active: true,
          },
        });

    await tx.auditLog.create({
      data: {
        actorId,
        action: "PAYMENT_ACCOUNT_UPDATED",
        entityType: "PAYMENT_SETTING",
        entityId: saved.id,
        metadata: {
          method: change.method,
          previousAccount: existing?.accountDetails ?? null,
          newAccount: accountDetails,
          previousInstructions: existing?.instructions ?? null,
          newInstructions: instructions,
        },
      },
    });
  }

  /**
   * Reports: Detailed department breakdown with attempt counts, average scores, and pass rates
   */
  async getDepartmentReports() {
    return this.analyticsService.getDepartmentReports();
  }
}

export { computeAttemptPercentage, computeDepartmentStats };

export const adminService = new AdminService();
