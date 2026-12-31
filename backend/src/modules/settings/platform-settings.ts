import { Prisma } from "@prisma/client";
import { config } from "../../config/env.js";
import prisma from "../../prisma.js";

export const PLATFORM_SETTINGS_ID = "platform";
export const DEFAULT_PASS_MARK = 50;

export interface PlatformSettings {
  /** Free trial credits given to a new student. */
  freeTrialQuota: number;
  /** Lowest percentage that counts as a pass. */
  passMarkPercentage: number;
}

const isMissingTable = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021";

/**
 * Settings that admins can change, or the defaults until they do.
 * Call it outside transactions: it uses its own connection.
 */
export async function getPlatformSettings(): Promise<PlatformSettings> {
  const saved = await prisma.platformSetting
    .findUnique({ where: { id: PLATFORM_SETTINGS_ID } })
    .catch((error: unknown) => {
      // Sign-up and exam submission must keep working if the code is deployed before the table
      if (!isMissingTable(error)) throw error;
      console.warn('Table "platform_settings" is missing, using defaults. Run "npx prisma db push".');
      return null;
    });

  return {
    freeTrialQuota: saved?.freeTrialQuota ?? config.freeTrialQuota,
    passMarkPercentage: saved?.passMarkPercentage ?? DEFAULT_PASS_MARK,
  };
}
