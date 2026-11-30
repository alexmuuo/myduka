import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import api from "../../api/api";
import SuperAdminShell, { Kpi } from "../../components/superadmin/SuperAdminShell";
import { formatCount, formatDate, formatMoney, titleCase } from "../../components/superadmin/format";

// One business: profile, plan, branches, staff, sales figures and recent audit
// entries, with Suspend / Reactivate. Backed by GET and PATCH
// /api/superadmin/businesses/:id.

function formatWhen(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function SuperAdminBusinessDetails() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get(`/superadmin/businesses/${id}`);
      setData(response.data);
    } catch (err) {
      setData(null);
      setError(
        err?.response?.status === 404
          ? "This business does not exist."
          : err?.response?.data?.message || "We could not load this business. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const business = data?.business;
  const subscription = data?.subscription;
  const stats = data?.stats || {};

  const toggle = async () => {
    const suspending = business.is_active !== false;
    const question = suspending
      ? `Suspend ${business.name}? Its staff are blocked and its online shop closes until you reactivate it. No data is deleted.`
      : `Reactivate ${business.name}? Its staff and online shop work again.`;
    if (!window.confirm(question)) return;
    setSaving(true);
    setNotice("");
    setError("");
    try {
      await api.patch(`/superadmin/businesses/${id}`, { is_active: !suspending });
      setNotice(suspending ? "Business suspended." : "Business is active again.");
      await load();
    } catch (err) {
      setError(err?.response?.data?.message || "We could not change the business. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const back = (
    <Link to="/superadmin/businesses" className="sa-btn" style={{ textDecoration: "none" }}>
      ← All businesses
    </Link>
  );

  return (
    <SuperAdminShell
      title={business?.name || "Business"}
      subtitle={business ? [business.city, business.country].filter(Boolean).join(", ") || business.email || "" : ""}
      actions={
        <div style={{ display: "flex", gap: 8 }}>
          {back}
          {business ? (
            <button type="button" className={`sa-btn ${business.is_active ? "danger" : "primary"}`} disabled={saving} onClick={toggle}>
              {saving ? "Saving..." : business.is_active ? "Suspend" : "Reactivate"}
            </button>
          ) : null}
        </div>
      }
    >
      <style>{styles}</style>

      {notice ? <p className="bd-notice" role="status">{notice}</p> : null}
      {error ? (
        <div className="sa-alert" role="alert">
          {error}{" "}
          {data || loading ? null : (
            <button type="button" onClick={load}>
              Try again
            </button>
          )}
        </div>
      ) : null}
      {loading && !data ? <p className="sa-empty">Loading business...</p> : null}

      {business ? (
        <>
          <div className="sa-kpis">
            <Kpi label="Revenue (30 days)" value={formatMoney(stats.revenue_30d)} hint={`POS ${formatMoney(stats.pos_revenue_30d)} · Online ${formatMoney(stats.online_revenue_30d)}`} />
            <Kpi label="Revenue (all time)" value={formatMoney(stats.revenue_total)} hint={`Last sale ${formatDate(stats.last_sale_at)}`} />
            <Kpi label="Sales" value={formatCount(Number(stats.pos_sales || 0) + Number(stats.online_orders || 0))} hint={`${formatCount(stats.pos_sales)} POS · ${formatCount(stats.online_orders)} online`} />
            <Kpi label="Products" value={formatCount(stats.products)} />
            <Kpi label="Pending online orders" value={formatCount(stats.pending_orders)} />
          </div>

          <section className="sa-card">
            <h2>Profile</h2>
            <dl className="bd-grid">
              <div><dt>Status</dt><dd><span className={`sa-tag ${business.is_active ? "ok" : "warn"}`}>{business.is_active ? "Active" : "Suspended"}</span></dd></div>
              <div><dt>Email</dt><dd>{business.email || "-"}</dd></div>
              <div><dt>Phone</dt><dd>{business.phone || "-"}</dd></div>
              <div><dt>Address</dt><dd>{[business.address, business.city, business.region].filter(Boolean).join(", ") || "-"}</dd></div>
              <div><dt>Website</dt><dd>{business.website || "-"}</dd></div>
              <div><dt>Joined</dt><dd>{formatDate(business.created_at)}</dd></div>
              <div>
                <dt>Online shop</dt>
                <dd>
                  {business.shop_published ? `Open at /s/${business.shop_slug}` : "Not published"}
                  {business.shop_slug ? <span className="sa-sub">Customer accounts {business.customer_accounts ? "on" : "off"}</span> : null}
                </dd>
              </div>
              <div>
                <dt>Plan</dt>
                <dd>
                  {subscription?.plan ? titleCase(subscription.plan) : "-"}
                  {subscription?.status ? <span className="sa-sub">{titleCase(subscription.status)}</span> : null}
                  {subscription?.trial_ends_at && subscription.status === "trial" ? (
                    <span className="sa-sub">Trial ends {formatDate(subscription.trial_ends_at)}</span>
                  ) : null}
                  {subscription?.current_period_end ? <span className="sa-sub">Period ends {formatDate(subscription.current_period_end)}</span> : null}
                </dd>
              </div>
            </dl>
            {business.description ? <p className="bd-desc">{business.description}</p> : null}
          </section>

          <section className="sa-card">
            <h2>Branches ({data.branches.length})</h2>
            {data.branches.length ? (
              <div className="sa-table-wrap">
                <table>
                  <thead><tr><th>Branch</th><th>Phone</th><th>Address</th><th>Status</th></tr></thead>
                  <tbody>
                    {data.branches.map((branch) => (
                      <tr key={branch.id}>
                        <td>{branch.name}{branch.is_main ? <span className="sa-tag">main</span> : null}</td>
                        <td>{branch.phone || "-"}</td>
                        <td>{branch.address || "-"}</td>
                        <td><span className={`sa-tag ${branch.is_active ? "ok" : "warn"}`}>{branch.is_active ? "Active" : "Inactive"}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="sa-empty">No branches yet.</p>
            )}
          </section>

          <section className="sa-card">
            <h2>Staff ({data.members.length})</h2>
            {data.members.length ? (
              <div className="sa-table-wrap">
                <table>
                  <thead><tr><th>Person</th><th>Role</th><th>Phone</th><th>Joined</th><th>Status</th></tr></thead>
                  <tbody>
                    {data.members.map((member) => (
                      <tr key={member.user_id}>
                        <td>
                          {member.full_name || member.email || "-"}
                          {member.full_name && member.email ? <span className="sa-sub">{member.email}</span> : null}
                        </td>
                        <td>{titleCase(member.role)}</td>
                        <td>{member.phone || "-"}</td>
                        <td>{formatDate(member.created_at)}</td>
                        <td><span className={`sa-tag ${member.is_active ? "ok" : "warn"}`}>{member.is_active ? "Active" : "Inactive"}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="sa-empty">No staff.</p>
            )}
          </section>

          <section className="sa-card">
            <h2>Recent activity</h2>
            {data.logs.length ? (
              <div className="sa-table-wrap">
                <table>
                  <thead><tr><th>When</th><th>Action</th><th>By</th></tr></thead>
                  <tbody>
                    {data.logs.map((log) => (
                      <tr key={log.id}>
                        <td>{formatWhen(log.created_at)}</td>
                        <td>{titleCase(log.action)}</td>
                        <td>{log.actor_name || log.actor_email || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="sa-empty">Nothing recorded for this business yet.</p>
            )}
          </section>
        </>
      ) : null}
    </SuperAdminShell>
  );
}

const styles = `
.bd-notice { margin: 0 0 14px; padding: 10px 12px; border-radius: 10px; background: #e7f6ef; color: #0f7a4d; font-size: 13px; }
.bd-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 16px 20px; margin: 0; }
.bd-grid dt { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .5px; color: var(--text-muted, #64748b); margin-bottom: 4px; }
.bd-grid dd { margin: 0; font-size: 14px; overflow-wrap: anywhere; }
.bd-desc { margin: 16px 0 0; font-size: 13px; color: var(--text-muted, #64748b); }
`;
