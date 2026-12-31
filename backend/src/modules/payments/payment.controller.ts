import type { Request, Response, NextFunction } from "express";
import path from "path";
import fs from "fs";
import { paymentService } from "./payment.service.js";
import { sendSuccess } from "../../common/utils/response.js";
import { UnauthorizedError, NotFoundError } from "../../common/errors/app-error.js";

export const getInstructionsHandler = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const instructions = await paymentService.getInstructions();
    sendSuccess(res, instructions);
  } catch (error) {
    next(error);
  }
};

export const createPaymentSettingHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new UnauthorizedError();
    }
    const setting = await paymentService.createPaymentSetting(req.user.id, req.body);
    sendSuccess(res, setting, "Payment method configured", 201);
  } catch (error) {
    next(error);
  }
};

export const listPackagesHandler = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const packages = await paymentService.listPackages();
    sendSuccess(res, packages);
  } catch (error) {
    next(error);
  }
};

export const createPackageHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const pkg = await paymentService.createPackage(req.user!.id, req.body);
    sendSuccess(res, pkg, "Package created successfully", 201);
  } catch (error) {
    next(error);
  }
};

export const listAllPackagesHandler = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    sendSuccess(res, await paymentService.listAllPackages());
  } catch (error) {
    next(error);
  }
};

export const updatePackageHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const pkg = await paymentService.updatePackage(req.user!.id, req.params.id as string, req.body);
    sendSuccess(res, pkg, "Package updated successfully");
  } catch (error) {
    next(error);
  }
};

export const submitPaymentHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new UnauthorizedError();
    }
    const result = await paymentService.submitPayment(
      req.user.id,
      req.body,
      req.file
    );
    sendSuccess(
      res,
      result,
      "Payment submitted successfully and pending admin verification",
      201
    );
  } catch (error) {
    next(error);
  }
};

export const getReceiptPreviewHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new UnauthorizedError();
    }
    const { id } = req.params;
    const result = await paymentService.getReceiptPreviewUrl(
      req.user.id,
      req.user.role,
      id as string
    );
    sendSuccess(res, result);
  } catch (error) {
    next(error);
  }
};

export const serveLocalReceiptFileHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new UnauthorizedError("Authentication required to access receipt files");
    }

    const { filename } = req.params;
    // Prevent directory traversal
    const safeFilename = path.basename(filename as string);
    const filePath = path.resolve(process.cwd(), "uploads", "receipts", safeFilename);

    try {
      await fs.promises.access(filePath);
    } catch {
      throw new NotFoundError("Receipt file not found");
    }

    // Role-based authorization & IDOR defense:
    // Only ADMIN, SUPER_ADMIN, or the student who owns this receipt may view it
    if (req.user.role !== "ADMIN" && req.user.role !== "SUPER_ADMIN") {
      const { prisma } = await import("../../prisma.js");
      const payment = await prisma.payment.findFirst({
        where: {
          userId: req.user.id,
          receiptKey: `receipts/${safeFilename}`,
        },
      });

      if (!payment) {
        throw new NotFoundError("Receipt file not found or unauthorized");
      }
    }

    // Secure response headers against MIME confusion and browser script execution
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'");
    res.sendFile(filePath);
  } catch (error) {
    next(error);
  }
};

export const listStudentPaymentsHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new UnauthorizedError();
    }
    const payments = await paymentService.listStudentPayments(req.user.id);
    sendSuccess(res, payments);
  } catch (error) {
    next(error);
  }
};

export const listAdminPaymentsHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { status } = req.query as { status?: "PENDING" | "APPROVED" | "REJECTED" };
    const queue = await paymentService.listAdminPayments(status);
    sendSuccess(res, queue);
  } catch (error) {
    next(error);
  }
};

export const approvePaymentHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new UnauthorizedError();
    }
    const { id } = req.params;
    const { decisionNote } = req.body;
    const result = await paymentService.approvePayment(
      req.user.id,
      id as string,
      decisionNote
    );
    sendSuccess(res, result, "Payment approved and access entitlement unlocked");
  } catch (error) {
    next(error);
  }
};

export const rejectPaymentHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new UnauthorizedError();
    }
    const { id } = req.params;
    const { decisionNote } = req.body;
    const result = await paymentService.rejectPayment(
      req.user.id,
      id as string,
      decisionNote
    );
    sendSuccess(res, result, "Payment rejected");
  } catch (error) {
    next(error);
  }
};
