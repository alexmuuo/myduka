import { useEffect, useState } from "react";
import api from "../../api/api";
import SuperAdminShell, { Kpi } from "../../components/superadmin/SuperAdminShell";
import { Field, LoadError, Modal, Pager, directoryStyles, modalStyles, useDirectory } from "../../components/superadmin/directory";
import { formatCount, formatDate, titleCase } from "../../components/superadmin/format";

// Every business's plan and billing state, with trials about to end flagged.
// Backed by GET /api/superadmin/subscriptions; "Change" uses
// PATCH /api/superadmin/subscriptions/<business_id> (plan, status, dates).

const STATUSES = ["trial", "active", "past_due", "cancelled", "expired"];

const dateInput = (value) => (value ? String(value).slice(0, 10) : "");

export default function SuperAdminSubscriptions() {
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ plan: "", status: "trial", trial_ends_at: "", current_period_end: "" });
  const [planChoices, setPlanChoices] = useState([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [status, setStatus] = useState("");
  const [plan, setPlan] = useState("");
  const { search, setSearch, query, page, setPage, data, loading, error, load } = useDirectory(
    "/superadmin/subscriptions",
    { status, plan },
    "We could not load the subscriptions. Please try again."
  );
  const rows = data?.subscriptions || [];
  const summary = data?.summary || [];
  const plans = [...new Set(summary.map((s) => s.plan))];

  useEffect(() => {
    if (!editing) return;
    let active = true;
    api
      .get("/superadmin/plans")
      .then((response) => active && setPlanChoices(response.data.plans || []))
      .catch(() => active && setFormError("We could not load the plan list."));
    return () => {
      active = false;
    };
  }, [editing]);

  const openEdit = (row) => {
    setForm({
      plan: row.plan || "free",
      status: row.status || "trial",
      trial_ends_at: dateInput(row.trial_ends_at),
      current_period_end: dateInput(row.current_period_end),
    });
    setFormError("");
    setEditing(row);
  };

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setFormError("");
    try {
      await api.patch("/superadmin/subscriptions/" + editing.business_id, {
        plan: form.plan,
        status: form.status,
        trial_ends_at: form.trial_ends_at || null,
        current_period_end: form.current_period_end || null,
      });
      setNotice(`${editing.business_name}: subscription updated.`);
      setEditing(null);
      load();
    } catch (err) {
      setFormError(err?.response?.data?.message || "We could not save this subscription. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const setField = (key) => (event) => setForm((previous) => ({ ...previous, [key]: event.target.value }));
  const sum = (fn) => summary.reduce((t, s) => t + fn(s), 0);

  return (
    <SuperAdminShell title="Subscriptions" subtitle="Plans and billing state for every business. Trials ending within 7 days are flagged. Use Change to move a business to another plan or status.">
      <style>{directoryStyles}</style>
      <style>{modalStyles}</style>
      {notice ? <div className="sd-notice" role="status">{notice}</div> : null}

      {summary.length ? (
        <div className="sa-kpis">
          <Kpi label="Subscriptions" value={formatCount(sum((s) => Number(s.businesses)))} />
          <Kpi label="On trial" value={formatCount(sum((s) => (s.status === "trial" ? Number(s.businesses) : 0)))} />
          <Kpi label="Paying" value={formatCount(sum((s) => (s.status === "active" ? Number(s.businesses) : 0)))} />
          <Kpi label="Trials ending soon" value={formatCount(sum((s) => Number(s.trials_ending_soon)))} hint="within 7 days" />
        </div>
      ) : null}

      <section className="sa-card">
        <div className="sd-toolbar">
          <input
            type="search"
            className="sd-search"
            placeholder="Search by business name"
            aria-label="Search subscriptions"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <select className="sd-select" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>{titleCase(s)}</option>
            ))}
          </select>
          <select className="sd-select" aria-label="Plan" value={plan} onChange={(e) => setPlan(e.target.value)}>
            <option value="">All plans</option>
            {plans.map((p) => (
              <option key={p} value={p}>{titleCase(p)}</option>
            ))}
          </select>
        </div>

        <LoadError error={error} onRetry={load} />
        {loading && !data ? <p className="sa-empty">Loading subscriptions...</p> : null}
        {data && !rows.length ? (
          <p className="sa-empty">{query || status || plan ? "No subscription matches these filters." : "No subscriptions yet."}</p>
        ) : null}

        {rows.length ? (
          <div className="sa-table-wrap" aria-busy={loading}>
            <table>
              <thead>
                <tr>
                  <th>Business</th>
                  <th>Plan</th>
                  <th>Status</th>
                  <th>Trial ends</th>
                  <th>Period ends</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      {row.business_name}
                      {row.business_active ? null : <span className="sa-tag warn" style={{ marginLeft: 8 }}>suspended</span>}
                    </td>
                    <td>{row.plan ? titleCase(row.plan) : "-"}</td>
                    <td>
                      <span className={`sa-tag ${row.status === "active" ? "ok" : row.trial_ending_soon ? "warn" : ""}`}>
                        {titleCase(row.status || "unknown")}
                      </span>
                      {row.trial_ending_soon ? <span className="sa-sub">Ending soon</span> : null}
                    </td>
                    <td>{formatDate(row.trial_ends_at)}</td>
                    <td>{formatDate(row.current_period_end)}</td>
                    <td className="r">
                      <button type="button" className="sa-btn" onClick={() => openEdit(row)}>
                        Change
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        <Pager page={page} setPage={setPage} total={data?.total || 0} loading={loading} noun="subscription" />
      </section>

      {editing ? (
        <Modal title={`Subscription: ${editing.business_name}`} onClose={() => setEditing(null)}>
          <form className="sd-form" onSubmit={save}>
            {formError ? (
              <div className="sa-alert sd-field full" role="alert">
                {formError}
              </div>
            ) : null}
            <Field id="sub-plan" label="Plan">
              <select id="sub-plan" value={form.plan} onChange={setField("plan")} required>
                {planChoices
                  .filter((choice) => choice.is_active || choice.code === form.plan)
                  .map((choice) => (
                    <option key={choice.code} value={choice.code}>
                      {choice.name}
                      {choice.is_active ? "" : " (off)"}
                    </option>
                  ))}
                {planChoices.length ? null : <option value={form.plan}>{titleCase(form.plan)}</option>}
              </select>
            </Field>
            <Field id="sub-status" label="Status">
              <select id="sub-status" value={form.status} onChange={setField("status")} required>
                {STATUSES.map((choice) => (
                  <option key={choice} value={choice}>
                    {titleCase(choice)}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="sub-trial" label="Trial ends" hint="Leave empty for none.">
              <input id="sub-trial" type="date" value={form.trial_ends_at} onChange={setField("trial_ends_at")} />
            </Field>
            <Field id="sub-period" label="Period ends" hint="Leave empty for none.">
              <input id="sub-period" type="date" value={form.current_period_end} onChange={setField("current_period_end")} />
            </Field>
            <div className="sd-actions">
              <button type="button" className="sa-btn" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button type="submit" className="sa-btn primary" disabled={saving}>
                {saving ? "Saving..." : "Save changes"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </SuperAdminShell>
  );
}
