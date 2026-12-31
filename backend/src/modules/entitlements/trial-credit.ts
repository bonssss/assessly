import type { Prisma, TrialUsage } from "@prisma/client";
import { config } from "../../config/env.js";
import { PaywallError } from "../../common/errors/app-error.js";

/**
 * Takes one free trial credit. Must run inside a transaction that is rolled back when
 * assertTrialCreditCovered throws: the increment locks the student's row until the
 * transaction ends, so simultaneous requests are counted one after another.
 */
export const takeTrialCredit = (
  tx: Prisma.TransactionClient,
  userId: string
): Promise<TrialUsage> =>
  tx.trialUsage.upsert({
    where: { userId },
    create: { userId, usedCount: 1, quotaLimit: config.freeTrialQuota },
    update: { usedCount: { increment: 1 } },
  });

export const assertTrialCreditCovered = (trial: TrialUsage): void => {
  if (trial.usedCount > trial.quotaLimit) {
    throw new PaywallError(
      "You have used all your free trial credits. An active package is required to continue."
    );
  }
};
