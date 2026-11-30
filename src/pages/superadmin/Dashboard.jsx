import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../../api/api";
import SuperAdminShell, { Kpi } from "../../components/superadmin/SuperAdminShell";
import { formatCount, formatDate, formatMoney, num } from "../../components/superadmin/format";

// Platform overview. Numbers come from GET /api/superadmin/dashboard and
// GET /api/superadmin/analytics; nothing on this page is a placeholder.

export default function SuperAdminDashboard() {
  const [overview, setOverview] = useState(null);
  const [totals, setTotals] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [dashboard, analytics] = await Promise.allSettled([
        api.get("/superadmin/dashboard"),
        api.get("/superadmin/analytics", { params: { months: 1 } }),
      ]);
      if (dashboard.status === "rejected") throw dashboard.reason;
      setOverview(dashboard.value.data);
      // Revenue is a bonus: the overview still shows if analytics is unavailable.
      setTotals(analytics.status === "fulfilled" ? analytics.value.data.totals : null);
    } catch (err) {
      setOverview(null);
      setError(err?.response?.data?.message || "We could not load the platform overview. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const stats = overview?.statistics || {};
  const recent = overview?.recent_businesses || [];

  return (
    <SuperAdminShell title="Platform overview" subtitle="Where MyDuka stands right now.">
      {error ? (
        <div className="sa-alert" role="alert">
          {error}{" "}
          <button type="button" onClick={load}>
            Try again
          </button>
        </div>
      ) : null}

      {loading && !overview ? <p className="sa-empty">Loading the overview...</p> : null}

      {overview ? (
        <>
          <section className="sa-kpis" aria-busy={loading}>
            <Kpi
              label="Businesses"
              value={formatCount(stats.total_businesses)}
              hint={`${formatCount(stats.active_businesses)} active · ${formatCount(stats.inactive_businesses)} suspended`}
            />
            <Kpi label="Users" value={formatCount(stats.total_users)} hint={`${formatCount(stats.total_memberships)} business memberships`} />
            <Kpi label="Platform admins" value={formatCount(stats.total_platform_admins)} />
            {totals ? (
              <>
                <Kpi
                  label="Total revenue"
                  value={formatMoney(totals.revenue)}
                  hint={`${formatCount(num(totals.pos_sales) + num(totals.online_sales))} sales`}
                />
                <Kpi
                  label="Selling now"
                  value={formatCount(totals.businesses_selling_30d)}
                  hint="businesses with a sale in the last 30 days"
                />
                <Kpi
                  label="Pending online orders"
                  value={formatCount(totals.pending_orders)}
                  hint="waiting for the shop to confirm"
                />
              </>
            ) : null}
          </section>

          <section className="sa-card">
            <h2>Newest businesses</h2>
            {recent.length ? (
              <div className="sa-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Business</th>
                      <th>Contact</th>
                      <th>Status</th>
                      <th>Joined</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((business) => (
                      <tr key={business.id}>
                        <td>
                          {business.name}
                          <span className="sa-sub">{business.slug}</span>
                        </td>
                        <td>
                          {business.email || "-"}
                          <span className="sa-sub">{business.phone || ""}</span>
                        </td>
                        <td>
                          <span className={`sa-tag ${business.is_active ? "ok" : "warn"}`}>
                            {business.is_active ? "Active" : "Suspended"}
                          </span>
                        </td>
                        <td>{formatDate(business.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="sa-empty">No businesses have registered yet.</p>
            )}
            <p style={{ margin: "14px 0 0", fontSize: 13 }}>
              <Link to="/superadmin/businesses">See all businesses</Link>
            </p>
          </section>
        </>
      ) : null}
    </SuperAdminShell>
  );
}
