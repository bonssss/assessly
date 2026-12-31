const LABELS: Record<string, string> = {
  PUBLISHED: "Published",
  DRAFT: "Draft",
  ARCHIVED: "Archived",
  ACTIVE: "Active",
  SUSPENDED: "Suspended",
};

export const statusLabel = (status: string): string => LABELS[status] ?? status;
