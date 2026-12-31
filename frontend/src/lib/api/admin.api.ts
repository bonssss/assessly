import { request, requestPage, type Page } from "./client";
import { MAX_PAGE_SIZE, listAll } from "./list-all";

interface PayoutAccount {
  accountNumber: string;
  displayName: string;
  instructions: string;
  active: boolean;
}

export interface PlatformSettings {
  freeTrialQuestions: number;
  passMarkPercentage: number;
  telebirr: PayoutAccount;
  cbe: PayoutAccount;
}

export const adminApi = {
  async getOverviewKPIs(): Promise<any> {
    return request("/admin/reports/overview");
  },

  async getDepartmentReports(): Promise<any[]> {
    return request("/admin/reports/departments");
  },

  async getSettings(): Promise<PlatformSettings> {
    return request("/admin/settings");
  },

  async updateSettings(data: Record<string, string | number>): Promise<PlatformSettings> {
    return request("/admin/settings", {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  async listAuditLogs(params?: {
    page?: number;
    limit?: number;
    action?: string;
  }): Promise<Page<any>> {
    const search = new URLSearchParams();
    if (params?.page) search.set("page", String(params.page));
    if (params?.limit) search.set("limit", String(params.limit));
    if (params?.action) search.set("action", params.action);
    const queryStr = search.toString();
    return requestPage(`/admin/audit-logs${queryStr ? `?${queryStr}` : ""}`);
  },

  async listUsers(params?: {
    page?: number;
    limit?: number;
    q?: string;
    role?: string;
  }): Promise<Page<any>> {
    const search = new URLSearchParams();
    if (params?.page) search.set("page", String(params.page));
    if (params?.limit) search.set("limit", String(params.limit));
    if (params?.q) search.set("q", params.q);
    if (params?.role) search.set("role", params.role);
    const queryStr = search.toString();
    return requestPage(`/admin/users${queryStr ? `?${queryStr}` : ""}`);
  },

  listAllUsers(): Promise<any[]> {
    return listAll(async (page) => {
      const { data, pagination } = await adminApi.listUsers({ page, limit: MAX_PAGE_SIZE });
      return { items: data, total: pagination.total };
    });
  },

  async updateUserRole(userId: string, role: string): Promise<any> {
    return request(`/admin/users/${userId}/role`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    });
  },

  async updateUserStatus(userId: string, status: string): Promise<any> {
    return request(`/admin/users/${userId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
  },
};
