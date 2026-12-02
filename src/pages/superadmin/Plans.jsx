import { useCallback, useEffect, useState } from "react";
import api from "../../api/api";
import SuperAdminShell, { Kpi } from "../../components/superadmin/SuperAdminShell";
import { Field, LoadError, Modal, directoryStyles, modalStyles } from "../../components/superadmin/directory";
import { formatCount, formatMoney } from "../../components/superadmin/format";

// The plans a business can be on. Backed by GET/POST /api/superadmin/plans and
// PATCH /api/superadmin/plans/<code>. Plans are switched off, never deleted, so
// every subscription keeps a plan to point at.

const EMPTY = {
  code: "",
  name: "",
  description: "",
  price_monthly: "0",
  currency: "KES",
  max_branches: "",
  max_staff: "",
  max_products: "",
  trial_days: "14",
  sort_order: "0",
  is_active: true,
};

const limit = (value) => (value == null ? "Unlimited" : formatCount(value));

function toForm(plan) {
  return {
    code: plan.code,
    name: plan.name || "",
    description: plan.description || "",
    price_monthly: String(plan.price_monthly ?? "0"),
    currency: plan.currency || "KES",
    max_branches: plan.max_branches == null ? "" : String(plan.max_branches),
    max_staff: plan.max_staff == null ? "" : String(plan.max_staff),
    max_products: plan.max_products == null ? "" : String(plan.max_products),
    trial_days: String(plan.trial_days ?? 14),
    sort_order: String(plan.sort_order ?? 0),
    is_active: plan.is_active !== false,
  };
}

function toPayload(form, creating) {
  const optional = (value) => (String(value).trim() === "" ? null : Number(value));
  const payload = {
    name: form.name,
    description: form.description,
    price_monthly: form.price_monthly,
    currency: form.currency,
    max_branches: optional(form.max_branches),
    max_staff: optional(form.max_staff),
    max_products: optional(form.max_products),
    trial_days: Number(form.trial_days),
    sort_order: Number(form.sort_order),
    is_active: form.is_active,
  };
  if (creating) payload.code = form.code;
  return payload;
}

export default function SuperAdminPlans() {
  const [plans, setPlans] = useState(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null); // null | "new" | plan code
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await api.get("/superadmin/plans");
      setPlans(response.data.plans || []);
    } catch (err) {
      setError(err?.response?.data?.message || "We could not load the plans. Please try again.");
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

  const openNew = () => {
    setForm(EMPTY);
    setFormError("");
    setEditing("new");
  };

  const openEdit = (plan) => {
    setForm(toForm(plan));
    setFormError("");
    setEditing(plan.code);
  };

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setFormError("");
    const creating = editing === "new";
    try {
      if (creating) {
        await api.post("/superadmin/plans", toPayload(form, true));
      } else {
        await api.patch("/superadmin/plans/" + editing, toPayload(form, false));
      }
      setEditing(null);
      setNotice(creating ? "Plan created." : "Plan saved.");
      await load();
    } catch (err) {
      setFormError(err?.response?.data?.message || "We could not save this plan. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (plan) => {
    setNotice("");
    try {
      await api.patch("/superadmin/plans/" + plan.code, { is_active: !plan.is_active });
      setNotice(plan.is_active ? `${plan.name} switched off.` : `${plan.name} switched on.`);
      await load();
    } catch (err) {
      setError(err?.response?.data?.message || "We could not change this plan. Please try again.");
    }
  };

  const active = (plans || []).filter((plan) => plan.is_active).length;
  const subscribers = (plans || []).reduce((total, plan) => total + Number(plan.subscribers || 0), 0);

  return (
    <SuperAdminShell
      title="Plans"
      subtitle="The plans businesses can be on. Switching a plan off stops new assignments; businesses already on it keep it."
      actions={
        <button type="button" className="sa-btn primary" onClick={openNew}>
          New plan
        </button>
      }
    >
      <style>{directoryStyles}</style>
      <style>{modalStyles}</style>

      {plans ? (
        <div className="sa-kpis">
          <Kpi label="Plans" value={formatCount(plans.length)} />
          <Kpi label="Active plans" value={formatCount(active)} />
          <Kpi label="Businesses on a plan" value={formatCount(subscribers)} />
        </div>
      ) : null}

      {notice ? <div className="sd-notice" role="status">{notice}</div> : null}

      <section className="sa-card">
        <LoadError error={error} onRetry={load} />
        {!plans && !error ? <p className="sa-empty">Loading plans...</p> : null}

        {plans?.length ? (
          <div className="sa-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Plan</th>
                  <th className="r">Price / month</th>
                  <th>Branches</th>
                  <th>Staff</th>
                  <th>Products</th>
                  <th>Trial</th>
                  <th className="r">Businesses</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {plans.map((plan) => (
                  <tr key={plan.code}>
                    <td>
                      {plan.name}
                      <span className="sa-sub">{plan.code}{plan.description ? ` · ${plan.description}` : ""}</span>
                    </td>
                    <td className="r">
                      {plan.currency === "KES"
                        ? formatMoney(plan.price_monthly)
                        : `${plan.currency} ${Number(plan.price_monthly).toLocaleString("en-KE")}`}
                    </td>
                    <td>{limit(plan.max_branches)}</td>
                    <td>{limit(plan.max_staff)}</td>
                    <td>{limit(plan.max_products)}</td>
                    <td>{plan.trial_days} days</td>
                    <td className="r">{formatCount(plan.subscribers)}</td>
                    <td>
                      <span className={`sa-tag ${plan.is_active ? "ok" : ""}`}>{plan.is_active ? "Active" : "Off"}</span>
                    </td>
                    <td className="r" style={{ whiteSpace: "nowrap" }}>
                      <button type="button" className="sa-btn" onClick={() => openEdit(plan)}>
                        Edit
                      </button>{" "}
                      {plan.code === "free" ? null : (
                        <button type="button" className={`sa-btn ${plan.is_active ? "danger" : ""}`} onClick={() => toggle(plan)}>
                          {plan.is_active ? "Switch off" : "Switch on"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {editing ? (
        <Modal title={editing === "new" ? "New plan" : "Edit plan"} onClose={() => setEditing(null)}>
          <form className="sd-form" onSubmit={save}>
            {formError ? (
              <div className="sa-alert sd-field full" role="alert">
                {formError}
              </div>
            ) : null}

            <Field id="plan-code" label="Code" hint={editing === "new" ? "Lowercase letters, numbers and hyphens. Cannot be changed later." : "The code cannot be changed."}>
              <input id="plan-code" value={form.code} onChange={set("code")} disabled={editing !== "new"} required />
            </Field>
            <Field id="plan-name" label="Name">
              <input id="plan-name" value={form.name} onChange={set("name")} maxLength={80} required />
            </Field>
            <div className="sd-field full">
              <label htmlFor="plan-description">Description</label>
              <textarea id="plan-description" value={form.description} onChange={set("description")} maxLength={300} />
            </div>
            <Field id="plan-price" label="Price per month">
              <input id="plan-price" type="number" min="0" step="0.01" value={form.price_monthly} onChange={set("price_monthly")} required />
            </Field>
            <Field id="plan-currency" label="Currency">
              <input id="plan-currency" value={form.currency} onChange={set("currency")} maxLength={3} required />
            </Field>
            <Field id="plan-branches" label="Branch limit" hint="Leave empty for unlimited.">
              <input id="plan-branches" type="number" min="1" step="1" value={form.max_branches} onChange={set("max_branches")} />
            </Field>
            <Field id="plan-staff" label="Staff limit" hint="Leave empty for unlimited.">
              <input id="plan-staff" type="number" min="1" step="1" value={form.max_staff} onChange={set("max_staff")} />
            </Field>
            <Field id="plan-products" label="Product limit" hint="Leave empty for unlimited.">
              <input id="plan-products" type="number" min="1" step="1" value={form.max_products} onChange={set("max_products")} />
            </Field>
            <Field id="plan-trial" label="Trial days">
              <input id="plan-trial" type="number" min="0" max="365" step="1" value={form.trial_days} onChange={set("trial_days")} required />
            </Field>
            <Field id="plan-order" label="Display order">
              <input id="plan-order" type="number" min="0" max="1000" step="1" value={form.sort_order} onChange={set("sort_order")} required />
            </Field>
            <div className="sd-field">
              <span className="sd-check">
                <input
                  id="plan-active"
                  type="checkbox"
                  checked={form.is_active}
                  onChange={set("is_active")}
                  disabled={editing === "free"}
                />
                <label htmlFor="plan-active">Available to assign</label>
              </span>
            </div>

            <p className="sa-empty full" style={{ gridColumn: "1 / -1", padding: 0 }}>
              Limits are recorded for the plan. They are not enforced inside a business yet.
            </p>

            <div className="sd-actions">
              <button type="button" className="sa-btn" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button type="submit" className="sa-btn primary" disabled={saving}>
                {saving ? "Saving..." : "Save plan"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </SuperAdminShell>
  );
}
