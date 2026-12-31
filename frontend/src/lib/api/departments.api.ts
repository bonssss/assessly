import { request } from "./client";

export const departmentsApi = {
  async list(): Promise<
    Array<{
      id: string;
      code: string;
      name: string;
      description?: string;
      _count?: { questions: number; resources: number; exams: number };
    }>
  > {
    return request("/departments");
  },

  /** Admin: includes archived departments. */
  async listAll(): Promise<any[]> {
    return request("/departments/all");
  },

  async update(
    id: string,
    data: { name?: string; description?: string; status?: string },
  ): Promise<any> {
    return request(`/departments/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  async create(data: { code: string; name: string; description?: string }): Promise<any> {
    return request("/departments", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },
};
