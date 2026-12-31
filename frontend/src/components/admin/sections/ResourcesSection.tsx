import { Download, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { DataTable } from "../DataTable";
import { Modal } from "../Modal";
import { PageHeader, StatusBadge, btn, input } from "@/components/ui-kit";
import { useAsk } from "@/components/use-ask";
import { api } from "@/lib/api";
import { statusLabel } from "@/lib/status-label";

const emptyResource = (departmentId = "") => ({
  title: "",
  description: "",
  topic: "",
  departmentId,
  accessLevel: "FREE",
  status: "PUBLISHED",
  file: null as File | null,
});

interface ResourcesSectionProps {
  departments: any[];
  getDeptName: (id: string) => string;
}

export function ResourcesSection({ departments, getDeptName }: ResourcesSectionProps) {
  const [resources, setResources] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showResourceModal, setShowResourceModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [newResource, setNewResource] = useState(emptyResource);
  /** The resource being edited, or null when uploading a new one */
  const [editingId, setEditingId] = useState<string | null>(null);
  const { ask, dialog } = useAsk();

  const loadResources = async () => {
    setLoading(true);
    try {
      setResources(await api.resources.listAll());
    } catch (err: any) {
      toast.error(err.message || "Failed to load resources");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadResources();
  }, []);

  useEffect(() => {
    if (departments.length > 0 && !newResource.departmentId) {
      setNewResource((prev) => ({ ...prev, departmentId: departments[0].id }));
    }
  }, [departments]);

  const handleUploadResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newResource.title.trim() || (!editingId && !newResource.file)) {
      toast.error("Title and File are required");
      return;
    }
    setSubmitting(true);
    try {
      const details = {
        title: newResource.title.trim(),
        description: newResource.description.trim(),
        topic: newResource.topic.trim(),
        accessLevel: newResource.accessLevel,
        status: newResource.status,
      };
      if (editingId) {
        await api.resources.update(editingId, details);
      } else {
        const fd = new FormData();
        for (const [key, value] of Object.entries(details)) fd.append(key, value);
        fd.append("departmentId", newResource.departmentId);
        fd.append("file", newResource.file!);
        await api.resources.upload(fd);
      }
      toast.success(editingId ? "Resource updated" : "Resource uploaded successfully!");
      setShowResourceModal(false);
      loadResources();
    } catch (err: any) {
      toast.error(err.message || "Failed to save resource");
    } finally {
      setSubmitting(false);
    }
  };

  const openNew = () => {
    setEditingId(null);
    setNewResource(emptyResource(departments[0]?.id));
    setShowResourceModal(true);
  };

  const openEdit = (resource: any) => {
    setEditingId(resource.id);
    setNewResource({
      title: resource.title,
      description: resource.description ?? "",
      topic: resource.topic ?? "",
      departmentId: resource.department.id,
      accessLevel: resource.accessLevel,
      status: resource.status,
      file: null,
    });
    setShowResourceModal(true);
  };

  const handleDeleteResource = async (id: string) => {
    const confirmed = await ask({
      title: "Delete this resource?",
      description: "The file is deleted for everyone and cannot be restored.",
      confirmLabel: "Delete resource",
    });
    if (confirmed === null) return;
    try {
      await api.resources.delete(id);
      toast.success("Resource deleted");
      setResources((prev) => prev.filter((r) => r.id !== id));
    } catch (err: any) {
      toast.error(err.message || "Failed to delete resource");
    }
  };

  const handleDownloadResource = async (id: string, _title: string) => {
    try {
      const res = await api.resources.getDownloadUrl(id);
      if (res.downloadUrl) {
        window.open(res.downloadUrl, "_blank");
      }
    } catch (err: any) {
      toast.error(err.message || "Could not retrieve download link");
    }
  };

  const actionBtn = (
    <button onClick={openNew} className={btn.primary}>
      <Plus className="size-4" /> Upload Resource
    </button>
  );

  return (
    <>
      {dialog}
      <PageHeader
        title="Learning Resources"
        description="Upload lecture notes, past papers, worksheets, and study guides."
        action={actionBtn}
      />

      <DataTable
        rows={resources}
        loading={loading}
        search={(r) => `${r.title} ${r.topic ?? ""}`}
        filters={{
          label: "Access",
          key: (r) => r.accessLevel,
          options: ["FREE", "PAID"],
        }}
        cols={[
          {
            h: "Title",
            r: (r) => (
              <div>
                <div className="font-medium">{r.title}</div>
                <div className="text-xs text-muted-foreground">{r.topic || "General"}</div>
              </div>
            ),
          },
          {
            h: "Department",
            r: (r) => (
              <span className="text-xs font-medium">
                {r.department?.name ?? getDeptName(r.departmentId)}
              </span>
            ),
          },
          {
            h: "Access Tier",
            r: (r) => (
              <span className="text-xs font-medium">
                {r.accessLevel === "PAID" ? "Paid" : "Free"}
              </span>
            ),
          },
          { h: "Status", r: (r) => <StatusBadge status={statusLabel(r.status)} /> },
          {
            h: "Uploaded",
            r: (r) => (
              <span className="text-xs text-muted-foreground">
                {new Date(r.createdAt || Date.now()).toLocaleDateString()}
              </span>
            ),
          },
        ]}
        actions={(r) => (
          <>
            <button
              onClick={() => handleDownloadResource(r.id, r.title)}
              className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              title="Download / View"
            >
              <Download className="size-4" />
            </button>
            <button
              onClick={() => openEdit(r)}
              className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              title="Edit resource"
            >
              <Pencil className="size-4" />
            </button>
            <button
              onClick={() => handleDeleteResource(r.id)}
              className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors"
              title="Delete resource"
            >
              <Trash2 className="size-4" />
            </button>
          </>
        )}
      />

      <Modal
        title={editingId ? "Edit Resource" : "Upload Learning Resource"}
        isOpen={showResourceModal}
        onClose={() => setShowResourceModal(false)}
      >
        <form onSubmit={handleUploadResource} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold mb-1">Title</label>
            <input
              type="text"
              value={newResource.title}
              onChange={(e) => setNewResource({ ...newResource, title: e.target.value })}
              placeholder="e.g. Midterm 2024 Solution Guide"
              className={input}
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Department</label>
              <select
                value={newResource.departmentId}
                onChange={(e) => setNewResource({ ...newResource, departmentId: e.target.value })}
                className={input}
                disabled={editingId !== null}
                required
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Access Level</label>
              <select
                value={newResource.accessLevel}
                onChange={(e) => setNewResource({ ...newResource, accessLevel: e.target.value })}
                className={input}
              >
                <option value="FREE">FREE</option>
                <option value="PAID">PAID</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-semibold">
              Topic
              <input
                value={newResource.topic}
                onChange={(e) => setNewResource({ ...newResource, topic: e.target.value })}
                maxLength={100}
                className={`${input} mt-1 font-normal`}
              />
            </label>
            <label className="block text-xs font-semibold">
              Status
              <select
                value={newResource.status}
                onChange={(e) => setNewResource({ ...newResource, status: e.target.value })}
                className={`${input} mt-1 font-normal`}
              >
                <option value="PUBLISHED">Published</option>
                <option value="DRAFT">Draft</option>
                <option value="ARCHIVED">Archived</option>
              </select>
            </label>
          </div>
          <label className="block text-xs font-semibold">
            Description
            <textarea
              value={newResource.description}
              onChange={(e) => setNewResource({ ...newResource, description: e.target.value })}
              maxLength={2000}
              className={`${input} mt-1 min-h-16 font-normal`}
            />
          </label>
          {!editingId && (
            <div>
              <label className="block text-xs font-semibold mb-1">
                File Attachment (PDF, DOCX)
              </label>
              <input
                type="file"
                onChange={(e) =>
                  setNewResource({
                    ...newResource,
                    file: e.target.files?.[0] ?? null,
                  })
                }
                className={`${input} file:mr-2 file:rounded file:border-0 file:bg-brand file:px-2 file:py-1 file:text-xs file:text-brand-foreground cursor-pointer`}
                required
              />
            </div>
          )}
          <div className="flex justify-end gap-2 border-t pt-4">
            <button type="button" onClick={() => setShowResourceModal(false)} className={btn.ghost}>
              Cancel
            </button>
            <button type="submit" disabled={submitting} className={btn.primary}>
              {submitting ? "Saving..." : editingId ? "Save Changes" : "Upload Resource"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
