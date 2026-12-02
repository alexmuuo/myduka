import { useCallback, useEffect, useState } from "react";
import api from "../../api/api";
import SuperAdminShell from "../../components/superadmin/SuperAdminShell";
import { Field, LoadError, modalStyles } from "../../components/superadmin/directory";
import { useTheme } from "../../context/ThemeContext";

// Platform-wide settings (GET/PATCH /api/superadmin/settings) and, per admin,
// how this screen looks (stored in this browser).

const CHOICES = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "Match my device" },
];

export default function SuperAdminSettings() {
  const { themePreference, setTheme } = useTheme();
  const [form, setForm] = useState(null);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await api.get("/superadmin/settings");
      const settings = response.data.settings || {};
      setForm({
        registrations_open: settings.registrations_open !== false,
        default_trial_days: String(settings.default_trial_days ?? 14),
        support_email: settings.support_email || "",
        support_phone: settings.support_phone || "",
      });
    } catch (err) {
      setError(err?.response?.data?.message || "We could not load the settings. Please try again.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const set = (key) => (event) =>
    setForm((previous) => ({
      ...previous,
      [key]: event.target.type === "checkbox" ? event.target.checked : event.target.value,
    }));

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setFormError("");
    setNotice("");
    try {
      await api.patch("/superadmin/settings", {
        registrations_open: form.registrations_open,
        default_trial_days: Number(form.default_trial_days),
        support_email: form.support_email,
        support_phone: form.support_phone,
      });
      setNotice("Settings saved.");
    } catch (err) {
      setFormError(err?.response?.data?.message || "We could not save the settings. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SuperAdminShell title="Settings" subtitle="Platform-wide switches, and how this screen looks for you.">
      <style>{modalStyles}</style>

      <section className="sa-card">
        <h2>Platform</h2>
        <LoadError error={error} onRetry={load} />
        {!form && !error ? <p className="sa-empty">Loading settings...</p> : null}

        {form ? (
          <form className="sd-form" onSubmit={save}>
            {formError ? (
              <div className="sa-alert sd-field full" role="alert">
                {formError}
              </div>
            ) : null}
            {notice ? (
              <div className="sd-notice sd-field full" role="status">
                {notice}
              </div>
            ) : null}

            <div className="sd-field full">
              <span className="sd-check">
                <input id="set-registrations" type="checkbox" checked={form.registrations_open} onChange={set("registrations_open")} />
                <label htmlFor="set-registrations">Allow new businesses to register</label>
              </span>
              <small>Turn this off to pause sign-ups. Existing businesses are not affected.</small>
            </div>

            <Field id="set-trial" label="Trial length for new businesses (days)" hint="Applied when a business registers.">
              <input id="set-trial" type="number" min="0" max="365" step="1" value={form.default_trial_days} onChange={set("default_trial_days")} required />
            </Field>
            <div />

            <Field id="set-email" label="Support email" hint="Shown to businesses on their support page.">
              <input id="set-email" type="email" value={form.support_email} onChange={set("support_email")} maxLength={120} />
            </Field>
            <Field id="set-phone" label="Support phone" hint="Shown to businesses on their support page.">
              <input id="set-phone" value={form.support_phone} onChange={set("support_phone")} maxLength={30} />
            </Field>

            <div className="sd-actions">
              <button type="submit" className="sa-btn primary" disabled={saving}>
                {saving ? "Saving..." : "Save settings"}
              </button>
            </div>
          </form>
        ) : null}
      </section>

      <section className="sa-card">
        <h2>Appearance</h2>
        <div role="group" aria-label="Theme" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {CHOICES.map((choice) => (
            <button
              key={choice.value}
              type="button"
              className={`sa-btn ${themePreference === choice.value ? "primary" : ""}`}
              aria-pressed={themePreference === choice.value}
              onClick={() => setTheme(choice.value)}
            >
              {choice.label}
            </button>
          ))}
        </div>
      </section>
    </SuperAdminShell>
  );
}
