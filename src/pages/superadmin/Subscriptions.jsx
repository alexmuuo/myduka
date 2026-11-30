import { useState } from "react";
import SuperAdminShell, { Kpi } from "../../components/superadmin/SuperAdminShell";
import { LoadError, Pager, directoryStyles, useDirectory } from "../../components/superadmin/directory";
import { formatCount, formatDate, titleCase } from "../../components/superadmin/format";

// Every business's plan and billing state, with trials about to end flagged.
// Read-only. Backed by GET /api/superadmin/subscriptions.

const STATUSES = ["trial", "active", "past_due", "cancelled", "expired"];

export default function SuperAdminSubscriptions() {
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
  const sum = (fn) => summary.reduce((t, s) => t + fn(s), 0);

  return (
    <SuperAdminShell title="Subscriptions" subtitle="Plans and billing state for every business. Trials ending within 7 days are flagged.">
      <style>{directoryStyles}</style>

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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        <Pager page={page} setPage={setPage} total={data?.total || 0} loading={loading} noun="subscription" />
      </section>
    </SuperAdminShell>
  );
}
