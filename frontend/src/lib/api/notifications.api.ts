import { request } from "./client";

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  target: "payments" | "exams" | "resources" | "admin-payments";
}

export const notificationsApi = {
  list(): Promise<NotificationItem[]> {
    return request("/notifications");
  },
};
