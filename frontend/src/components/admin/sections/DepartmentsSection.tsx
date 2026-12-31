import { Pencil, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { DataTable } from "../DataTable";
import { Modal } from "../Modal";
import { PageHeader, StatusBadge, btn, input } from "@/components/ui-kit";
import { api } from "@/lib/api";
import { statusLabel } from "@/lib/status-label";

const EMPTY = { id: "", code: "", name: "", description: "", status: "ACTIVE" };

interface DepartmentsSectionProps {
  /** Lets the other screens refresh their department lists. */
  onRefresh: () => void;
}

export function DepartmentsSection({ onRefresh }: DepartmentsSectionProps) {
  // Loaded here because this screen also shows archived departments
  const [departments, setDepartments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showDeptModal, setShowDeptModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [newDept, setNewDept] = useState(EMPTY);

  const load = () =>
    api.departments
      .listAll()
      .then(setDepartments)
      .catch((err) => toast.error(err.message || "Failed to load departments"))
      .finally(() => setLoading(false));

  useEffect(() => {
    load();
  }, []);

  const open = (department: typeof EMPTY) => {
    setNewDept(department);
    setShowDeptModal(true);
  };

  const handleCreateDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDept.code.trim() || !newDept.name.trim()) {
      toast.error("Code and Name are required");
      return;
    }
    setSubmitting(true);
    try {
      const details = { name: newDept.name.trim(), description: newDept.description.trim() };
      if (newDept.id) {
        await api.departments.update(newDept.id, { ...details, status: newDept.status });
      } else {
        await api.departments.create({ ...details, code: newDept.code.trim().toUpperCase() });
      }
      toast.success(`Department ${details.name} saved`);
      setShowDeptModal(false);
      load();
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || "Failed to save department");
    } finally {
      setSubmitting(false);
    }
  };

  const actionBtn = (
    <button onClick={() => open(EMPTY)} className={btn.primary}>
      <Plus className="size-4" /> New Department
    </button>
  );

  return (
    <>
      <PageHeader
        title="Academic Departments"
        description="Manage university faculties, curricula, and enrollments."
        action={actionBtn}
      />

      <DataTable
        rows={departments}
        loading={loading}
        search={(r) => `${r.name} ${r.code}`}
        cols={[
          { h: "Code", r: (r) => <span className="font-mono font-semibold">{r.code}</span> },
          {
            h: "Name",
            r: (r) => (
              <div>
                <div className="font-medium">{r.name}</div>
                {r.description && (
                  <div className="text-xs text-muted-foreground line-clamp-1">{r.description}</div>
                )}
              </div>
            ),
          },
          {
            h: "Questions",
            r: (r) => <span className="font-medium">{r._count?.questions ?? "—"}</span>,
          },
          {
            h: "Resources",
            r: (r) => <span>{r._count?.resources ?? "—"}</span>,
          },
          {
            h: "Exams",
            r: (r) => <span>{r._count?.exams ?? "—"}</span>,
          },
          { h: "Status", r: (r) => <StatusBadge status={statusLabel(r.status)} /> },
        ]}
        actions={(r) => (
          <button
            onClick={() => open({ ...r, description: r.description ?? "" })}
            className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            title="Edit department"
          >
            <Pencil className="size-4" />
          </button>
        )}
      />

      <Modal
        title={newDept.id ? "Edit Department" : "Add Academic Department"}
        isOpen={showDeptModal}
        onClose={() => setShowDeptModal(false)}
      >
        <form onSubmit={handleCreateDepartment} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold mb-1">Code (Unique)</label>
            <input
              type="text"
              value={newDept.code}
              onChange={(e) => setNewDept({ ...newDept, code: e.target.value })}
              placeholder="e.g. CS, EE, MED, LAW"
              disabled={newDept.id !== ""}
              className={input}
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Department Name</label>
            <input
              type="text"
              value={newDept.name}
              onChange={(e) => setNewDept({ ...newDept, name: e.target.value })}
              placeholder="e.g. Computer Science & Software Engineering"
              className={input}
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Description</label>
            <textarea
              value={newDept.description}
              onChange={(e) => setNewDept({ ...newDept, description: e.target.value })}
              placeholder="Curriculum overview..."
              className={`${input} min-h-20 text-xs`}
            />
          </div>
          {newDept.id && (
            <label className="block text-xs font-semibold">
              Status
              <select
                value={newDept.status}
                onChange={(e) => setNewDept({ ...newDept, status: e.target.value })}
                className={`${input} mt-1 font-normal`}
              >
                <option value="ACTIVE">Active</option>
                <option value="ARCHIVED">Archived (new students cannot join)</option>
              </select>
            </label>
          )}
          <div className="flex justify-end gap-2 border-t pt-4">
            <button type="button" onClick={() => setShowDeptModal(false)} className={btn.ghost}>
              Cancel
            </button>
            <button type="submit" disabled={submitting} className={btn.primary}>
              {submitting ? "Saving..." : "Save Department"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
