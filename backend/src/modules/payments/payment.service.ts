import type { Prisma } from "@prisma/client";
import prisma from "../../prisma.js";
import {
  BadRequestError,
  NotFoundError,
  ConflictError,
  ForbiddenError,
} from "../../common/errors/app-error.js";
import { sendPaymentDecisionEmail } from "../../common/utils/email.js";
import { storageProvider } from "../../common/storage/index.js";
import type {
  SubmitPaymentInput,
  CreatePackageInput,
  UpdatePackageInput,
  PaymentSettingInput,
} from "./payment.schema.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const departmentSelect = { select: { id: true, name: true, code: true } };

const recipientSelect = { select: { email: true, fullName: true } };

/** Only an explicit all-department package may unlock everything. */
const coversAllDepartments = (pkg: { scope: string }) => pkg.scope === "ALL_DEPARTMENTS";

export class PaymentService {
  /**
   * Get active payment settings / instructions (Telebirr, bank details)
   */
  async getInstructions() {
    return prisma.paymentSetting.findMany({
      where: { active: true },
      orderBy: { createdAt: "asc" },
    });
  }

  /**
   * Super Admin: Configure or create payment settings
   */
  async createPaymentSetting(actorId: string, data: PaymentSettingInput) {
    return prisma.$transaction(async (tx) => {
      const setting = await tx.paymentSetting.create({ data });
      await tx.auditLog.create({
        data: {
          actorId,
          action: "PAYMENT_ACCOUNT_CREATED",
          entityType: "PAYMENT_SETTING",
          entityId: setting.id,
          metadata: { method: setting.method, newAccount: setting.accountDetails },
        },
      });
      return setting;
    });
  }

  /**
   * List purchasable packages
   */
  async listPackages() {
    return prisma.package.findMany({
      where: { status: "PUBLISHED" },
      orderBy: { price: "asc" },
    });
  }

  /**
   * Admin: Create package
   */
  async createPackage(actorId: string, data: CreatePackageInput) {
    return prisma.$transaction(async (tx) => {
      const pkg = await tx.package.create({ data });
      await tx.auditLog.create({
        data: {
          actorId,
          action: "PACKAGE_CREATED",
          entityType: "PACKAGE",
          entityId: pkg.id,
          metadata: { name: pkg.name, price: data.price, scope: pkg.scope },
        },
      });
      return pkg;
    });
  }

  /**
   * Admin: List every package, including drafts and archived ones
   */
  async listAllPackages() {
    return prisma.package.findMany({ orderBy: { createdAt: "asc" } });
  }

  /**
   * Admin: Change a package. Payments and passes that already exist keep their price and end date.
   */
  async updatePackage(actorId: string, id: string, data: UpdatePackageInput) {
    const existing = await prisma.package.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundError("Package not found");
    }
    return prisma.$transaction(async (tx) => {
      const pkg = await tx.package.update({ where: { id }, data });
      await tx.auditLog.create({
        data: {
          actorId,
          action: "PACKAGE_UPDATED",
          entityType: "PACKAGE",
          entityId: id,
          metadata: { name: existing.name, oldPrice: existing.price.toString(), updates: data },
        },
      });
      return pkg;
    });
  }

  /**
   * Student: Submit payment evidence (receipt file + transaction ref)
   */
  async submitPayment(
    userId: string,
    data: SubmitPaymentInput,
    file?: Express.Multer.File
  ) {
    if (!file) {
      throw new BadRequestError("A payment receipt image or PDF is required");
    }

    const { packageId, channel, transactionRef } = data;

    // Verify package exists and is active
    const pkg = await prisma.package.findUnique({
      where: { id: packageId },
    });

    if (!pkg || pkg.status !== "PUBLISHED") {
      throw new NotFoundError("Selected package is not available");
    }

    const departmentId = coversAllDepartments(pkg)
      ? null
      : await this.requireEnrolledDepartment(userId, data.departmentId);

    await this.assertReferenceUnused(prisma, channel, transactionRef);

    // Upload receipt to configured storage provider (Local Disk or S3/Cloudflare R2)
    const stored = await storageProvider.uploadFile(file, "receipts");

    // Create payment in PENDING status
    const payment = await prisma
      .$transaction(async (tx) => {
        // Simultaneous submissions of one reference wait here, so only the first gets through
        const lockKey = `payment:${channel}:${transactionRef}`.toLowerCase();
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
        await this.assertReferenceUnused(tx, channel, transactionRef);
        return tx.payment.create({
          data: {
            userId,
            packageId,
            departmentId,
            amount: pkg.price,
            channel,
            transactionRef,
            receiptKey: stored.key,
            status: "PENDING",
          },
          include: {
            package: {
              select: { id: true, name: true, price: true, currency: true },
            },
            department: departmentSelect,
          },
        });
      })
      .catch(async (error: unknown) => {
        await storageProvider.deleteFile(stored.key).catch(() => {});
        throw error;
      });

    return {
      payment,
      receiptPreviewUrl: stored.url,
    };
  }

  private async assertReferenceUnused(
    db: Prisma.TransactionClient,
    channel: string,
    transactionRef: string
  ): Promise<void> {
    const existing = await db.payment.findFirst({
      where: {
        channel: { equals: channel, mode: "insensitive" },
        transactionRef: { equals: transactionRef, mode: "insensitive" },
        status: { in: ["PENDING", "APPROVED"] },
      },
    });
    if (existing) {
      throw new ConflictError(
        "A payment with this transaction reference has already been submitted or approved"
      );
    }
  }

  private async requireEnrolledDepartment(userId: string, departmentId?: string) {
    if (!departmentId) {
      throw new BadRequestError("Choose the department this pass is for");
    }
    const enrollment = await prisma.userDepartment.findUnique({
      where: { userId_departmentId: { userId, departmentId } },
      include: { department: { select: { status: true } } },
    });
    if (enrollment?.status !== "ACTIVE" || enrollment.department.status !== "ACTIVE") {
      throw new BadRequestError("You can only buy a pass for a department you are enrolled in");
    }
    return departmentId;
  }

  /**
   * Student & Admin: Get secure, time-limited preview/download URL for receipt (SRS §10.2, §10.3)
   */
  async getReceiptPreviewUrl(userId: string, role: string, paymentId: string) {
    const payment = await prisma.payment.findUnique({
      where: { id: paymentId },
    });

    if (!payment) {
      throw new NotFoundError("Payment record not found");
    }

    // IDOR protection: only owner or administrator can view receipt (AC-11)
    if (role !== "ADMIN" && role !== "SUPER_ADMIN" && payment.userId !== userId) {
      throw new ForbiddenError("You are not authorized to access this receipt");
    }

    const url = await storageProvider.getSignedUrl(payment.receiptKey, 900);

    return {
      paymentId: payment.id,
      receiptKey: payment.receiptKey,
      signedUrl: url,
      expiresInSeconds: 900,
    };
  }

  /**
   * Student: View personal payment history and approval feedback
   */
  async listStudentPayments(userId: string) {
    const list = await prisma.payment.findMany({
      where: { userId },
      include: {
        package: {
          select: { id: true, name: true, price: true, currency: true, scope: true },
        },
        department: departmentSelect,
      },
      orderBy: { createdAt: "desc" },
    });
    return list.map((p) => ({
      ...p,
      paymentMethod: p.channel,
      transactionReference: p.transactionRef,
      adminNote: p.decisionNote,
    }));
  }

  /**
   * Admin: List pending payments queue with filters
   */
  async listAdminPayments(status?: "PENDING" | "APPROVED" | "REJECTED") {
    const where: any = {};
    if (status) {
      where.status = status;
    }

    return prisma.payment.findMany({
      where,
      include: {
        user: {
          select: { id: true, fullName: true, email: true },
        },
        package: {
          select: { id: true, name: true, price: true, currency: true, scope: true },
        },
        department: departmentSelect,
        reviewedBy: {
          select: { id: true, fullName: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  /**
   * Admin: Approve payment & activate entitlement atomically (FR-PAY-09, BR-10, BR-11)
   */
  async approvePayment(adminId: string, paymentId: string, decisionNote?: string) {
    const payment = await prisma.payment.findUnique({
      where: { id: paymentId },
      include: { package: true, department: departmentSelect, user: recipientSelect },
    });

    if (!payment) {
      throw new NotFoundError("Payment record not found");
    }

    if (payment.status !== "PENDING") {
      throw new ConflictError(
        `Payment cannot be approved because it has already been processed (Current status: ${payment.status})`
      );
    }

    const now = new Date();
    const pkg = payment.package;
    const departmentId = coversAllDepartments(pkg) ? null : payment.departmentId;

    // Submitted before students chose a department: approving would unlock every department
    if (!departmentId && !coversAllDepartments(pkg)) {
      throw new ConflictError(
        "This payment has no department. Reject it with a note asking the student to resubmit and choose one."
      );
    }

    // Calculate entitlement expiration date
    let expiresAt: Date | null = null;
    if (pkg.durationDays) {
      expiresAt = new Date(now.getTime() + pkg.durationDays * MS_PER_DAY);
    }

    const result = await prisma.$transaction(async (tx) => {
      // 1. Update Payment status to APPROVED
      const updatedPayment = await this.decidePendingPayment(tx, paymentId, {
        status: "APPROVED",
        reviewedById: adminId,
        reviewedAt: now,
        decisionNote: decisionNote ?? "Payment verified and approved",
      });

      // 2. Create matching active Entitlement
      const entitlement = await tx.entitlement.create({
        data: {
          userId: payment.userId,
          packageId: pkg.id,
          departmentId,
          startsAt: now,
          expiresAt,
          remainingCredits: pkg.questionLimit ?? null,
          status: "ACTIVE",
          sourcePaymentId: payment.id,
        },
      });

      // 3. Log Audit Trail (FR-AUD-01)
      await tx.auditLog.create({
        data: {
          actorId: adminId,
          action: "PAYMENT_APPROVED",
          entityType: "PAYMENT",
          entityId: payment.id,
          metadata: {
            studentId: payment.userId,
            packageId: pkg.id,
            departmentId,
            amount: payment.amount.toString(),
            decisionNote,
          },
        },
      });

      return {
        payment: updatedPayment,
        entitlement,
      };
    });

    if (payment.user) {
      await sendPaymentDecisionEmail(payment.user, {
        approved: true,
        packageName: pkg.name,
        unlocks: payment.department?.name ?? "All departments",
        expiresAt,
      });
    }
    return result;
  }

  /**
   * Records a decision only if the payment is still pending. The check and the update are one
   * statement, so when two admins decide at the same moment only the first one succeeds.
   */
  private async decidePendingPayment(
    tx: Prisma.TransactionClient,
    paymentId: string,
    decision: Prisma.PaymentUncheckedUpdateManyInput
  ) {
    const { count } = await tx.payment.updateMany({
      where: { id: paymentId, status: "PENDING" },
      data: decision,
    });
    if (count === 0) {
      throw new ConflictError("Another administrator has just processed this payment");
    }
    return tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
  }

  /**
   * Admin: Reject payment with required reason (FR-PAY-10)
   */
  async rejectPayment(adminId: string, paymentId: string, decisionNote: string) {
    const payment = await prisma.payment.findUnique({
      where: { id: paymentId },
      include: { package: { select: { name: true } }, user: recipientSelect },
    });

    if (!payment) {
      throw new NotFoundError("Payment record not found");
    }

    if (payment.status !== "PENDING") {
      throw new ConflictError(
        `Payment cannot be rejected because it has already been processed (Current status: ${payment.status})`
      );
    }

    const now = new Date();

    const rejected = await prisma.$transaction(async (tx) => {
      const updatedPayment = await this.decidePendingPayment(tx, paymentId, {
        status: "REJECTED",
        reviewedById: adminId,
        reviewedAt: now,
        decisionNote,
      });

      await tx.auditLog.create({
        data: {
          actorId: adminId,
          action: "PAYMENT_REJECTED",
          entityType: "PAYMENT",
          entityId: payment.id,
          metadata: {
            studentId: payment.userId,
            reason: decisionNote,
          },
        },
      });

      return updatedPayment;
    });

    if (payment.user) {
      await sendPaymentDecisionEmail(payment.user, {
        approved: false,
        packageName: payment.package.name,
        reason: decisionNote,
      });
    }
    return rejected;
  }
}

export const paymentService = new PaymentService();
