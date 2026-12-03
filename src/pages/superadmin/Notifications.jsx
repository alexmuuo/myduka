import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../../api/api";
import SuperAdminShell from "../../components/superadmin/SuperAdminShell";
import { LoadError } from "../../components/superadmin/directory";
import { formatCount } from "../../components/superadmin/format";

// Platform alerts worked out from live data (GET /api/superadmin/notifications).
// Nothing is stored: an alert disappears once its cause is fixed.

const SEVERITY = {
  danger: { label: "Needs action", tag: "warn" },
  warning: { label: "Watch", tag: "" },
  info: { label: "For your information", tag: "ok" },
};

export default function SuperAdminNotifications() {
  const [alerts, setAlerts] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await api.get("/superadmin/notifications");
      setAlerts(response.data.notifications || []);
    } catch (err) {
      setError(err?.response?.data?.message || "We could not load the notifications. Please try again.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <SuperAdminShell
      title="Notifications"
      subtitle="Platform alerts from live data. They clear on their own once the cause is fixed."
      actions={
        <button type="button" className="sa-btn" onClick={load}>
          Refresh
        </button>
      }
    >
      <section className="sa-card">
        <LoadError error={error} onRetry={load} />
        {!alerts && !error ? <p className="sa-empty">Loading notifications...</p> : null}
        {alerts && alerts.length === 0 ? (
          <p className="sa-empty">Nothing needs your attention right now.</p>
        ) : null}

        {alerts?.length ? (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10 }}>
            {alerts.map((alert) => {
              const level = SEVERITY[alert.severity] || SEVERITY.info;
              return (
                <li
                  key={alert.id}
                  style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center", padding: "12px 4px", borderBottom: "1px solid var(--border)" }}
                >
                  <div>
                    <strong>{alert.title}</strong>{" "}
                    <span className={`sa-tag ${level.tag}`}>{formatCount(alert.count)}</span>
                    <span className="sa-sub">
                      {level.label}
                      {alert.names?.length
                        ? ` · ${alert.names.join(", ")}${alert.more ? ` and ${formatCount(alert.more)} more` : ""}`
                        : ""}
                    </span>
                  </div>
                  <Link className="sa-btn" to={alert.link}>
                    Review
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : null}
      </section>
    </SuperAdminShell>
  );
}
