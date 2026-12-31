import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { PageHeader, Section, btn, input, td, th } from "@/components/ui-kit";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 25;
const SEARCH_DELAY_MS = 300;

interface AuditLog {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: { fullName: string; email: string } | null;
}

const readable = (action: string) => {
  const words = action.toLowerCase().replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const describe = (metadata: AuditLog["metadata"]) =>
  Object.entries(metadata ?? {})
    .filter(([, value]) => value !== null && value !== undefined)
    .map(([key, value]) => `${key}: ${typeof value === "object" ? JSON.stringify(value) : value}`)
    .join(" · ");

export function AuditSection() {
  const [logs, setLogs] = useState<AuditLog[] | null>(null);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [action, setAction] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(
      () => {
        api.admin
          .listAuditLogs({
            page,
            limit: PAGE_SIZE,
            action: action.trim().replace(/\s+/g, "_"),
          })
          .then((res) => {
            if (!active) return;
            setError(null);
            setLogs(res.data);
            setTotalPages(Math.max(1, res.pagination.totalPages));
          })
          .catch((err) => active && setError(err.message || "The audit log could not be loaded"));
      },
      action ? SEARCH_DELAY_MS : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [page, action]);

  return (
    <>
      <PageHeader
        title="Audit Log"
        description="Who changed what: payments, roles, settings, exams, packages and more."
      />
      <Section
        title="Activity"
        action={
          <input
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setPage(1);
            }}
            placeholder="Filter, e.g. payment approved"
            aria-label="Filter by action"
            className={cn(input, "w-64 py-1.5 text-xs")}
          />
        }
      >
        {error || !logs || logs.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">
            {error ?? (logs ? "No activity found." : "Loading…")}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b bg-muted/40">
                <tr>
                  {["When", "Who", "Action", "Details"].map((h) => (
                    <th key={h} className={th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td className={`${td} whitespace-nowrap text-xs text-muted-foreground`}>
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className={td}>
                      <div className="font-medium">{log.actor?.fullName ?? "System"}</div>
                      <div className="text-xs text-muted-foreground">{log.actor?.email}</div>
                    </td>
                    <td className={`${td} whitespace-nowrap font-medium`}>
                      {readable(log.action)}
                    </td>
                    <td className={`${td} max-w-md break-words text-xs text-muted-foreground`}>
                      {describe(log.metadata)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between border-t px-4 py-3 text-xs text-muted-foreground">
          <span>
            Page {page} of {totalPages}
          </span>
          <div className="flex gap-1">
            <button
              className={btn.ghost}
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
              aria-label="Previous page"
            >
              <ChevronLeft className="size-4" />
            </button>
            <button
              className={btn.ghost}
              disabled={page >= totalPages}
              onClick={() => setPage(page + 1)}
              aria-label="Next page"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        </div>
      </Section>
    </>
  );
}
