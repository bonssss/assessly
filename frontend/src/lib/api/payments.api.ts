import { API_BASE_URL, authStorage, request } from "./client";

export interface PendingPayment {
  id: string;
  amount: string;
  transactionRef: string;
  user: { fullName: string; email: string };
  package: { name: string; currency: string; scope: string };
  department: { name: string } | null;
}

export interface AccessPackage {
  id: string;
  name: string;
  price: string;
  currency: string;
  scope: "ALL_DEPARTMENTS" | "DEPARTMENT";
  durationDays: number | null;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
}

export const paymentsApi = {
  /** Admin: includes drafts and archived packages. */
  listAllPackages(): Promise<AccessPackage[]> {
    return request("/payments/admin/packages");
  },

  createPackage(data: Record<string, unknown>): Promise<AccessPackage> {
    return request("/payments/admin/packages", { method: "POST", body: JSON.stringify(data) });
  },

  updatePackage(id: string, data: Record<string, unknown>): Promise<AccessPackage> {
    return request(`/payments/admin/packages/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  async getInstructions(): Promise<any[]> {
    return request("/payments/instructions");
  },

  async getPackages(): Promise<any[]> {
    return request("/payments/packages");
  },

  async submitPayment(formData: FormData): Promise<any> {
    return request("/payments", {
      method: "POST",
      body: formData,
    });
  },

  async listMyPayments(): Promise<any[]> {
    return request("/payments/me");
  },

  listPendingPayments(): Promise<PendingPayment[]> {
    return request("/payments/admin/queue?status=PENDING");
  },

  async listAdminPayments(params?: { status?: string }): Promise<any[]> {
    const search = new URLSearchParams();
    if (params?.status && params.status !== "All") {
      search.set("status", params.status.toUpperCase());
    }
    const queryStr = search.toString();
    return request(`/payments/admin/queue${queryStr ? `?${queryStr}` : ""}`);
  },

  /**
   * Returns a URL the browser can display. Cloud storage gives a signed URL that works as is.
   * Local storage gives an API path that needs the auth header, so it is fetched into a blob
   * URL, which the caller should release with URL.revokeObjectURL.
   */
  async getReceiptPreviewUrl(paymentId: string): Promise<string> {
    const { signedUrl } = await request<{ signedUrl: string }>(
      `/payments/${paymentId}/receipt-url`,
    );
    if (!signedUrl.startsWith("/")) return signedUrl;

    const apiBase = new URL(API_BASE_URL, window.location.origin);
    const response = await fetch(new URL(signedUrl, apiBase).href, {
      headers: { Authorization: `Bearer ${authStorage.getToken()}` },
    });
    if (!response.ok) throw new Error("Could not load the receipt file");
    return URL.createObjectURL(await response.blob());
  },

  async approve(paymentId: string, note?: string): Promise<any> {
    return request(`/payments/${paymentId}/approve`, {
      method: "POST",
      body: JSON.stringify({ decisionNote: note }),
    });
  },

  async reject(paymentId: string, rejectionReason: string): Promise<any> {
    return request(`/payments/${paymentId}/reject`, {
      method: "POST",
      body: JSON.stringify({ decisionNote: rejectionReason }),
    });
  },
};
