import { request, requestPage, type Page } from "./client";
import { MAX_PAGE_SIZE, listAll } from "./list-all";

export const resourcesApi = {
  /** Every resource the user may see. */
  listAll(): Promise<any[]> {
    return listAll(async (page) => {
      const { data, pagination } = await resourcesApi.list({ page, limit: MAX_PAGE_SIZE });
      return { items: data, total: pagination.total };
    });
  },

  async list(params?: {
    departmentId?: string;
    accessLevel?: string;
    page?: number;
    limit?: number;
  }): Promise<Page<any>> {
    const search = new URLSearchParams();
    if (params?.departmentId) search.set("departmentId", params.departmentId);
    if (params?.accessLevel) search.set("accessLevel", params.accessLevel);
    if (params?.page) search.set("page", String(params.page));
    if (params?.limit) search.set("limit", String(params.limit));
    const queryStr = search.toString();
    return requestPage(`/resources${queryStr ? `?${queryStr}` : ""}`);
  },

  async upload(formData: FormData): Promise<any> {
    return request("/resources", {
      method: "POST",
      body: formData,
    });
  },

  async update(id: string, data: Record<string, unknown>): Promise<any> {
    return request(`/resources/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  async delete(id: string): Promise<any> {
    return request(`/resources/${id}`, {
      method: "DELETE",
    });
  },

  async getDownloadUrl(resourceId: string): Promise<{ downloadUrl: string; title: string }> {
    return request(`/resources/${resourceId}/download`);
  },
};
