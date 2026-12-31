import { Pencil, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { DataTable } from "../DataTable";
import { Modal } from "../Modal";
import { PageHeader, StatusBadge, btn, input } from "@/components/ui-kit";
import { api } from "@/lib/api";
import type { AccessPackage } from "@/lib/api/payments.api";
import { statusLabel } from "@/lib/status-label";

const EMPTY = {
  id: "",
  name: "",
  price: "",
  scope: "DEPARTMENT",
  durationDays: "",
  status: "PUBLISHED",
};

export function PackagesSection() {
  const [packages, setPackages] = useState<AccessPackage[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = () =>
    api.payments
      .listAllPackages()
      .then(setPackages)
      .catch((err) => toast.error(err.message || "Failed to load packages"))
      .finally(() => setLoading(false));

  useEffect(() => {
    load();
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSubmitting(true);
    const durationDays = form.durationDays ? Number(form.durationDays) : null;
    const details = { name: form.name.trim(), price: Number(form.price), status: form.status };
    try {
      if (form.id) {
        await api.payments.updatePackage(form.id, { ...details, durationDays });
      } else {
        await api.payments.createPackage({
          ...details,
          scope: form.scope,
          ...(durationDays && { durationDays }),
        });
      }
      toast.success("Package saved");
      setForm(null);
      await load();
    } catch (err: any) {
      toast.error(err.message || "Failed to save package");
    } finally {
      setSubmitting(false);
    }
  };

  const edit = (item: AccessPackage) =>
    setForm({
      id: item.id,
      name: item.name,
      price: String(Number(item.price)),
      scope: item.scope,
      durationDays: item.durationDays ? String(item.durationDays) : "",
      status: item.status,
    });

  return (
    <>
      <PageHeader
        title="Access Packages"
        description="Set what students can buy, the price and how long access lasts."
        action={
          <button onClick={() => setForm(EMPTY)} className={btn.primary}>
            <Plus className="size-4" /> New Package
          </button>
        }
      />

      <DataTable
        rows={packages}
        loading={loading}
        search={(r) => r.name}
        filters={{ key: (r) => r.status, options: ["PUBLISHED", "DRAFT", "ARCHIVED"] }}
        cols={[
          { h: "Name", r: (r) => <span className="font-medium">{r.name}</span> },
          {
            h: "Price",
            r: (r) => (
              <span className="font-semibold">
                {Number(r.price).toLocaleString()} {r.currency}
              </span>
            ),
          },
          {
            h: "Unlocks",
            r: (r) => (r.scope === "ALL_DEPARTMENTS" ? "All departments" : "One department"),
          },
          { h: "Duration", r: (r) => (r.durationDays ? `${r.durationDays} days` : "No end date") },
          { h: "Status", r: (r) => <StatusBadge status={statusLabel(r.status)} /> },
        ]}
        actions={(r) => (
          <button
            onClick={() => edit(r)}
            className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            title="Edit package"
          >
            <Pencil className="size-4" />
          </button>
        )}
      />

      <Modal
        title={form?.id ? "Edit Package" : "New Package"}
        isOpen={form !== null}
        onClose={() => setForm(null)}
      >
        {form && (
          <form onSubmit={save} className="space-y-4">
            <label className="block text-xs font-semibold">
              Name
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className={`${input} mt-1 font-normal`}
                minLength={2}
                required
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-semibold">
                Price (ETB)
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  className={`${input} mt-1 font-normal`}
                  required
                />
              </label>
              <label className="block text-xs font-semibold">
                Duration in days
                <input
                  type="number"
                  min="1"
                  value={form.durationDays}
                  onChange={(e) => setForm({ ...form, durationDays: e.target.value })}
                  placeholder="No end date"
                  className={`${input} mt-1 font-normal`}
                />
              </label>
              <label className="block text-xs font-semibold">
                Unlocks
                <select
                  value={form.scope}
                  onChange={(e) => setForm({ ...form, scope: e.target.value })}
                  disabled={Boolean(form.id)}
                  className={`${input} mt-1 font-normal disabled:opacity-60`}
                >
                  <option value="DEPARTMENT">One department</option>
                  <option value="ALL_DEPARTMENTS">All departments</option>
                </select>
              </label>
              <label className="block text-xs font-semibold">
                Status
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                  className={`${input} mt-1 font-normal`}
                >
                  <option value="PUBLISHED">On sale</option>
                  <option value="DRAFT">Draft</option>
                  <option value="ARCHIVED">Archived</option>
                </select>
              </label>
            </div>
            {form.id && (
              <p className="text-xs text-muted-foreground">
                Existing passes and submitted payment amounts do not change. A payment still waiting
                for approval gets the new duration.
              </p>
            )}
            <div className="flex justify-end gap-2 border-t pt-4">
              <button type="button" onClick={() => setForm(null)} className={btn.ghost}>
                Cancel
              </button>
              <button type="submit" disabled={submitting} className={btn.primary}>
                {submitting ? "Saving..." : "Save Package"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
