import { KeyRound, Loader2, Shield } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHeader, Section, btn, input } from "@/components/ui-kit";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

const EMPTY_SETTINGS = {
  freeTrialQuestions: 0,
  telebirrNumber: "",
  telebirrInstructions: "",
  cbeAccount: "",
  cbeInstructions: "",
  passMarkPercentage: 0,
};

const toForm = (settings: Awaited<ReturnType<typeof api.admin.getSettings>>) => ({
  freeTrialQuestions: settings.freeTrialQuestions,
  telebirrNumber: settings.telebirr.accountNumber,
  telebirrInstructions: settings.telebirr.instructions,
  cbeAccount: settings.cbe.accountNumber,
  cbeInstructions: settings.cbe.instructions,
  passMarkPercentage: settings.passMarkPercentage,
});

export function SettingsSection() {
  const { user } = useAuth();
  const canEditAccounts = user?.role === "SUPER_ADMIN";
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [passwordUpdating, setPasswordUpdating] = useState(false);

  const [settingsForm, setSettingsForm] = useState(EMPTY_SETTINGS);
  const [savedSettings, setSavedSettings] = useState(EMPTY_SETTINGS);

  const [adminPasswordForm, setAdminPasswordForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  const loadSettings = async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const loaded = toForm(await api.admin.getSettings());
      setSettingsForm(loaded);
      setSavedSettings(loaded);
    } catch (err: any) {
      setLoadFailed(true);
      toast.error(err.message || "Failed to load settings");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    // Send only what changed, so saving one setting never overwrites another
    const changes = Object.fromEntries(
      Object.entries(settingsForm).filter(
        ([key, value]) => value !== savedSettings[key as keyof typeof savedSettings],
      ),
    );
    if (Object.keys(changes).length === 0) {
      toast.info("No changes to save.");
      return;
    }

    setSubmitting(true);
    try {
      const updated = toForm(await api.admin.updateSettings(changes));
      setSettingsForm(updated);
      setSavedSettings(updated);
      toast.success("Platform settings saved successfully!");
    } catch (err: any) {
      toast.error(err.message || "Failed to update settings");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminPasswordForm.currentPassword) {
      toast.error("Please enter your current administrator password.");
      return;
    }
    if (adminPasswordForm.newPassword.length < 6) {
      toast.error("New password must be at least 6 characters long.");
      return;
    }
    if (adminPasswordForm.newPassword !== adminPasswordForm.confirmPassword) {
      toast.error("New password and confirmation do not match.");
      return;
    }
    setPasswordUpdating(true);
    try {
      const res = await api.auth.changePassword({
        currentPassword: adminPasswordForm.currentPassword,
        newPassword: adminPasswordForm.newPassword,
      });
      toast.success(res.message || "Administrator password updated successfully!");
      setAdminPasswordForm({
        currentPassword: "",
        newPassword: "",
        confirmPassword: "",
      });
    } catch (err: any) {
      toast.error(err.message || "Failed to update administrator password.");
    } finally {
      setPasswordUpdating(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Platform Settings"
        description="Configure payment gateway credentials, pass marks, and trial policies."
      />

      <div className="space-y-6 max-w-2xl">
        <Section title="System Settings & Payment Gateway">
          {loading ? (
            <div className="p-8 text-center text-sm text-muted-foreground flex items-center justify-center gap-2">
              <Loader2 className="size-4 animate-spin text-brand" />
              <span>Loading configuration...</span>
            </div>
          ) : loadFailed ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              <p className="mb-3">Could not load the current settings.</p>
              <button type="button" onClick={loadSettings} className={btn.primary}>
                Try again
              </button>
            </div>
          ) : (
            <form className="grid gap-5 p-5" onSubmit={handleSaveSettings}>
              <div>
                <label className="block text-sm font-semibold mb-1">
                  Free Trial Questions Quota
                </label>
                <p className="text-xs text-muted-foreground mb-2">
                  Free credits for practice answers and exams. Saving a new value applies it to
                  every current student and to new ones.
                </p>
                <input
                  type="number"
                  min="0"
                  max="50"
                  aria-label="Free trial quota"
                  value={settingsForm.freeTrialQuestions}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, freeTrialQuestions: Number(e.target.value) })
                  }
                  className={input}
                  required
                />
              </div>

              {!canEditAccounts && (
                <p className="border-t pt-4 text-xs text-muted-foreground">
                  Only a Super Admin can change the payment accounts below.
                </p>
              )}

              <div className="border-t pt-4">
                <label className="block text-sm font-semibold mb-1">Telebirr Account Number</label>
                <input
                  type="text"
                  aria-label="Telebirr account number"
                  disabled={!canEditAccounts}
                  value={settingsForm.telebirrNumber}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, telebirrNumber: e.target.value })
                  }
                  className={input}
                  required
                />
                <label className="block text-xs font-medium text-muted-foreground mt-2 mb-1">
                  Telebirr Instructions
                </label>
                <textarea
                  aria-label="Telebirr instructions"
                  disabled={!canEditAccounts}
                  value={settingsForm.telebirrInstructions}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, telebirrInstructions: e.target.value })
                  }
                  className={`${input} min-h-20`}
                />
              </div>

              <div className="border-t pt-4">
                <label className="block text-sm font-semibold mb-1">
                  Commercial Bank of Ethiopia (CBE) Account
                </label>
                <input
                  type="text"
                  aria-label="CBE account number"
                  disabled={!canEditAccounts}
                  value={settingsForm.cbeAccount}
                  onChange={(e) => setSettingsForm({ ...settingsForm, cbeAccount: e.target.value })}
                  className={input}
                  required
                />
                <label className="block text-xs font-medium text-muted-foreground mt-2 mb-1">
                  CBE Transfer Instructions
                </label>
                <textarea
                  aria-label="CBE instructions"
                  disabled={!canEditAccounts}
                  value={settingsForm.cbeInstructions}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, cbeInstructions: e.target.value })
                  }
                  className={`${input} min-h-20`}
                />
              </div>

              <div className="border-t pt-4">
                <label className="block text-sm font-semibold mb-1">Exam Pass Mark (%)</label>
                <p className="text-xs text-muted-foreground mb-2">
                  Applies to every exam. Past results are shown against the new pass mark too.
                </p>
                <input
                  type="number"
                  min="1"
                  max="100"
                  aria-label="Pass mark"
                  value={settingsForm.passMarkPercentage}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, passMarkPercentage: Number(e.target.value) })
                  }
                  className={input}
                  required
                />
              </div>

              <div className="border-t pt-4">
                <button type="submit" disabled={submitting} className={btn.primary}>
                  {submitting ? (
                    <>
                      <Loader2 className="size-4 animate-spin" /> Saving...
                    </>
                  ) : (
                    "Save Platform Settings"
                  )}
                </button>
              </div>
            </form>
          )}
        </Section>

        <Section
          title="Security & Administrator Credentials"
          action={
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Shield className="size-4 text-emerald-600" />
              <span>Privileged Account</span>
            </div>
          }
        >
          <form className="space-y-4 p-5" onSubmit={handleAdminChangePassword}>
            <div>
              <label className="block text-sm font-semibold mb-1">Current Password</label>
              <input
                type="password"
                required
                value={adminPasswordForm.currentPassword}
                onChange={(e) =>
                  setAdminPasswordForm({ ...adminPasswordForm, currentPassword: e.target.value })
                }
                className={input}
                placeholder="Enter current password"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-semibold mb-1">New Password</label>
                <input
                  type="password"
                  required
                  value={adminPasswordForm.newPassword}
                  onChange={(e) =>
                    setAdminPasswordForm({ ...adminPasswordForm, newPassword: e.target.value })
                  }
                  className={input}
                  placeholder="Min 6 characters"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold mb-1">Confirm New Password</label>
                <input
                  type="password"
                  required
                  value={adminPasswordForm.confirmPassword}
                  onChange={(e) =>
                    setAdminPasswordForm({
                      ...adminPasswordForm,
                      confirmPassword: e.target.value,
                    })
                  }
                  className={input}
                  placeholder="Re-enter new password"
                />
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button type="submit" disabled={passwordUpdating} className={btn.primary}>
                {passwordUpdating ? (
                  <>
                    <Loader2 className="size-4 animate-spin" /> Updating...
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1.5">
                    <KeyRound className="size-4" />
                    Update Password
                  </span>
                )}
              </button>
            </div>
          </form>
        </Section>
      </div>
    </>
  );
}
