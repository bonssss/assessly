import { authStorage, request, type ApiUser, type AuthResponse } from "./client";

export const authApi = {
  async register(data: {
    fullName: string;
    email: string;
    password: string;
    departmentIds: string[];
  }): Promise<AuthResponse> {
    const res = await request<AuthResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify(data),
    });
    authStorage.setToken(res.token);
    authStorage.setUser(res.user);
    return res;
  },

  async login(data: { email: string; password: string }): Promise<AuthResponse> {
    const res = await request<AuthResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify(data),
    });
    authStorage.setToken(res.token);
    authStorage.setUser(res.user);
    return res;
  },

  async getMe(): Promise<{
    user: ApiUser;
    departments: any[];
    enrollments: Array<{
      status: string;
      department: { id: string; name: string; status: string };
    }>;
    trialUsage: any;
    activeEntitlements: any[];
  }> {
    const { id, fullName, email, role, status, enrollments, trialUsage, entitlements } =
      await request<any>("/auth/me");
    const user: ApiUser = { id, fullName, email, role, status };
    authStorage.setUser(user);
    return {
      user,
      departments: enrollments.map((e: any) => e.department),
      enrollments,
      trialUsage,
      activeEntitlements: entitlements,
    };
  },

  async updateProfile(data: { fullName: string }): Promise<void> {
    await request("/auth/me", { method: "PATCH", body: JSON.stringify(data) });
  },

  logout() {
    authStorage.clear();
  },

  async forgotPassword(email: string): Promise<{ message: string }> {
    return request<{ message: string }>("/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  },

  async resetPassword(data: { token: string; newPassword: string }): Promise<{ message: string }> {
    return request<{ message: string }>("/auth/reset-password", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async changePassword(data: {
    currentPassword: string;
    newPassword: string;
  }): Promise<{ message: string }> {
    const { message, token } = await request<{ message: string; token: string }>(
      "/auth/change-password",
      { method: "POST", body: JSON.stringify(data) },
    );
    // The old token stopped working with the old password
    authStorage.setToken(token);
    return { message };
  },
};
