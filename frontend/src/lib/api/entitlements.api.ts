import { request } from "./client";

export const entitlementsApi = {
  async getStatus(): Promise<{
    hasActiveEntitlement: boolean;
    activeEntitlements: any[];
    passMarkPercentage: number;
    trial: { usedCount: number; quotaLimit: number; remaining: number };
  }> {
    return request("/entitlements/status");
  },
};

