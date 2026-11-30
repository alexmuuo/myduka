import { useState } from "react";
import SuperAdminShell from "../../components/superadmin/SuperAdminShell";
import { LoadError, Pager, directoryStyles, useDirectory } from "../../components/superadmin/directory";
import { titleCase } from "../../components/superadmin/format";

// The platform-wide trail of recorded actions, newest first. Read-only.
// Backed by GET /api/superadmin/audit-logs.

function formatWhen(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function describeChange(oldValues, newValues) {
  const keys = Object.keys(newValues || {});
  if (!keys.length) return "";
  return keys
    .slice(0, 4)
    .map((key) => `${titleCase(key)}: ${oldValues && key in oldValues ? `${String(oldValues[key])} → ` : ""}${String(newValues[key])}`)
    .join("; ");
}

export default function SuperAdminAuditLogs() {
  const [action, setAction] = useState("");
  const { search, setSearch, query, page, setPage, data, loading, error, load } = useDirectory(
    "/superadmin/audit-logs",
    { action },
    "We could not load the audit log. Please try again."
  );
  const logs = data?.logs || [];
  const actions = data?.actions || [];

  return (
    <SuperAdminShell title="Audit logs" subtitle="Who did what, and when, across the platform.">
      <style>{directoryStyles}</style>
      <section className="sa-card">
        <div className="sd-toolbar">
          <input
            type="search"
            className="sd-search"
            placeholder="Search by business, person or action"
            aria-label="Search audit logs"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <select className="sd-select" aria-label="Action" value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">All actions</option>
            {actions.map((a) => (
              <option key={a} value={a}>{titleCase(a)}</option>
            ))}
          </select>
        </div>

        <LoadError error={error} onRetry={load} />
        {loading && !data ? <p className="sa-empty">Loading audit log...</p> : null}
        {data && !logs.length ? (
          <p className="sa-empty">{query || action ? "No entry matches these filters." : "Nothing has been recorded yet."}</p>
        ) : null}

        {logs.length ? (
          <div className="sa-table-wrap" aria-busy={loading}>
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Action</th>
                  <th>Business</th>
                  <th>By</th>
                  <th>Change</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td>{formatWhen(log.created_at)}</td>
                    <td>
                      {titleCase(log.action)}
                      {log.entity_type ? <span className="sa-sub">{titleCase(log.entity_type)}</span> : null}
                    </td>
                    <td>{log.business_name || "-"}</td>
                    <td>{log.actor_name || log.actor_email || "-"}</td>
                    <td>{describeChange(log.old_values, log.new_values) || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        <Pager page={page} setPage={setPage} total={data?.total || 0} loading={loading} noun="entry" />
      </section>
    </SuperAdminShell>
  );
}
