import { useCallback, useEffect, useMemo, useState } from "react";
import { NavLink } from "react-router-dom";
import api from "../../api/api";

// Platform analytics for the Super Admin. Every number comes from
// GET /api/superadmin/analytics (see backend/superadmin_analytics.py); nothing
// on this page is a placeholder.

const NAVIGATION = [
  { label: "Overview", path: "/superadmin/dashboard", icon: "◫" },
  { label: "Businesses", path: "/superadmin/businesses", icon: "▦" },
  { label: "Users", path: "/superadmin/users", icon: "♙" },
  { label: "Subscriptions", path: "/superadmin/subscriptions", icon: "▤" },
  { label: "Analytics", path: "/superadmin/analytics", icon: "▥" },
  { label: "Support", path: "/superadmin/support", icon: "✉" },
  { label: "Audit Logs", path: "/superadmin/audit-logs", icon: "◷" },
  { label: "Settings", path: "/superadmin/settings", icon: "⚙" },
];

const PERIODS = [
  { months: 3, label: "3 months" },
  { months: 6, label: "6 months" },
  { months: 12, label: "12 months" },
];

const money = new Intl.NumberFormat("en-KE", {
  style: "currency",
  currency: "KES",
  maximumFractionDigits: 0,
});
const count = new Intl.NumberFormat("en-KE");

const num = (value) => Number(value ?? 0) || 0;
const formatMoney = (value) => money.format(num(value));
const formatCount = (value) => count.format(num(value));

function monthLabel(key) {
  const [year, month] = String(key).split("-").map(Number);
  if (!year || !month) return String(key);
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleString("en-GB", {
    month: "short",
    timeZone: "UTC",
  });
}

function titleCase(value) {
  const text = String(value ?? "").replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ---------------------------------------------------------------------------
// Charts (plain SVG, no chart library)
// ---------------------------------------------------------------------------

const CHART_W = 680;
const CHART_H = 240;
const PAD = { left: 8, right: 8, top: 14, bottom: 34 };

function niceMax(value) {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 5, 10].find((m) => value <= m * magnitude) * magnitude;
  return step;
}

function StackedRevenueChart({ monthly }) {
  const peak = niceMax(
    Math.max(...monthly.map((m) => num(m.pos_revenue) + num(m.online_revenue)), 0)
  );
  const slot = (CHART_W - PAD.left - PAD.right) / monthly.length;
  const barW = Math.min(46, slot * 0.6);
  const plotH = CHART_H - PAD.top - PAD.bottom;
  const y = (value) => PAD.top + plotH - (value / peak) * plotH;

  return (
    <svg
      viewBox={`0 0 ${CHART_W} ${CHART_H}`}
      role="img"
      aria-label="Monthly revenue, point of sale and online"
      className="sa-chart"
    >
      <line x1={PAD.left} x2={CHART_W - PAD.right} y1={y(0)} y2={y(0)} className="sa-axis" />
      <line x1={PAD.left} x2={CHART_W - PAD.right} y1={y(peak)} y2={y(peak)} className="sa-grid" />
      <text x={PAD.left} y={y(peak) - 4} className="sa-tick">
        {formatMoney(peak)}
      </text>
      {monthly.map((m, index) => {
        const pos = num(m.pos_revenue);
        const online = num(m.online_revenue);
        const x = PAD.left + slot * index + (slot - barW) / 2;
        return (
          <g key={m.month}>
            <title>
              {`${monthLabel(m.month)}: POS ${formatMoney(pos)}, online ${formatMoney(online)}`}
            </title>
            <rect
              x={x}
              y={y(pos)}
              width={barW}
              height={Math.max(0, y(0) - y(pos))}
              className="sa-bar-pos"
            />
            <rect
              x={x}
              y={y(pos + online)}
              width={barW}
              height={Math.max(0, y(pos) - y(pos + online))}
              className="sa-bar-online"
            />
            <text x={x + barW / 2} y={CHART_H - 12} textAnchor="middle" className="sa-label">
              {monthLabel(m.month)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function GrowthChart({ monthly }) {
  const peak = niceMax(
    Math.max(...monthly.flatMap((m) => [num(m.new_businesses), num(m.new_users)]), 0)
  );
  const slot = (CHART_W - PAD.left - PAD.right) / monthly.length;
  const barW = Math.min(22, slot * 0.3);
  const plotH = CHART_H - PAD.top - PAD.bottom;
  const y = (value) => PAD.top + plotH - (value / peak) * plotH;

  return (
    <svg
      viewBox={`0 0 ${CHART_W} ${CHART_H}`}
      role="img"
      aria-label="New businesses and new users per month"
      className="sa-chart"
    >
      <line x1={PAD.left} x2={CHART_W - PAD.right} y1={y(0)} y2={y(0)} className="sa-axis" />
      <line x1={PAD.left} x2={CHART_W - PAD.right} y1={y(peak)} y2={y(peak)} className="sa-grid" />
      <text x={PAD.left} y={y(peak) - 4} className="sa-tick">
        {formatCount(peak)}
      </text>
      {monthly.map((m, index) => {
        const businesses = num(m.new_businesses);
        const users = num(m.new_users);
        const center = PAD.left + slot * index + slot / 2;
        return (
          <g key={m.month}>
            <title>
              {`${monthLabel(m.month)}: ${businesses} new businesses, ${users} new users`}
            </title>
            <rect
              x={center - barW - 2}
              y={y(businesses)}
              width={barW}
              height={Math.max(0, y(0) - y(businesses))}
              className="sa-bar-pos"
            />
            <rect
              x={center + 2}
              y={y(users)}
              width={barW}
              height={Math.max(0, y(0) - y(users))}
              className="sa-bar-online"
            />
            <text x={center} y={CHART_H - 12} textAnchor="middle" className="sa-label">
              {monthLabel(m.month)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function Legend({ items }) {
  return (
    <div className="sa-legend">
      {items.map(([className, label]) => (
        <span key={label}>
          <i className={className} /> {label}
        </span>
      ))}
    </div>
  );
}

function Kpi({ label, value, hint }) {
  return (
    <div className="sa-kpi">
      <span>{label}</span>
      <strong>{value}</strong>
      {hint ? <small>{hint}</small> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function SuperAdminAnalytics() {
  const [months, setMonths] = useState(6);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (period) => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get("/superadmin/analytics", { params: { months: period } });
      setData(response.data);
    } catch (err) {
      setData(null);
      setError(
        err?.response?.data?.message || "We could not load the platform analytics. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(months);
  }, [load, months]);

  const totals = data?.totals || {};
  const monthly = useMemo(() => data?.monthly || [], [data]);
  const hasSales = monthly.some((m) => num(m.pos_revenue) + num(m.online_revenue) > 0);
  const hasGrowth = monthly.some((m) => num(m.new_businesses) + num(m.new_users) > 0);

  return (
    <div className="sa-layout">
      <style>{styles}</style>

      <aside className="sa-sidebar">
        <div className="sa-brand">
          <span className="sa-brand-icon">M</span>
          <div>
            <strong>MyDuka</strong>
            <small>SUPER ADMIN</small>
          </div>
        </div>
        <nav className="sa-nav" aria-label="Super admin">
          {NAVIGATION.map((item) => (
            <NavLink key={item.path} to={item.path} className={({ isActive }) => (isActive ? "active" : "")}>
              <span aria-hidden="true">{item.icon}</span>
              {item.label}
            </NavLink>
          ))}
        </nav>
      </aside>

      <main className="sa-main">
        <div className="sa-content">
          <div className="sa-heading">
            <div>
              <h1>Platform analytics</h1>
              <p>Live figures from every business on MyDuka. Voided and cancelled sales are not counted.</p>
            </div>
            <div className="sa-periods" role="group" aria-label="Period">
              {PERIODS.map((period) => (
                <button
                  key={period.months}
                  type="button"
                  aria-pressed={months === period.months}
                  onClick={() => setMonths(period.months)}
                >
                  {period.label}
                </button>
              ))}
            </div>
          </div>

          {error ? (
            <div className="sa-alert" role="alert">
              {error}{" "}
              <button type="button" onClick={() => load(months)}>
                Try again
              </button>
            </div>
          ) : null}

          {loading && !data ? <p className="sa-empty">Loading analytics...</p> : null}

          {data ? (
            <>
              <section className="sa-kpis" aria-busy={loading}>
                <Kpi
                  label="Total revenue"
                  value={formatMoney(totals.revenue)}
                  hint={`POS ${formatMoney(totals.pos_revenue)} · online ${formatMoney(totals.online_revenue)}`}
                />
                <Kpi
                  label="Sales"
                  value={formatCount(num(totals.pos_sales) + num(totals.online_sales))}
                  hint={`${formatCount(totals.pos_sales)} POS · ${formatCount(totals.online_sales)} online`}
                />
                <Kpi
                  label="Businesses"
                  value={formatCount(totals.businesses)}
                  hint={`${formatCount(totals.businesses_selling_30d)} sold in the last 30 days`}
                />
                <Kpi label="Users" value={formatCount(totals.users)} hint={`${formatCount(totals.branches)} branches`} />
                <Kpi
                  label="Online shops open"
                  value={formatCount(totals.published_shops)}
                  hint={`${formatCount(totals.customers)} shop customers`}
                />
                <Kpi
                  label="Pending online orders"
                  value={formatCount(totals.pending_orders)}
                  hint="waiting for the shop to confirm"
                />
              </section>

              <section className="sa-card">
                <h2>Revenue by month</h2>
                {hasSales ? (
                  <>
                    <StackedRevenueChart monthly={monthly} />
                    <Legend items={[["sa-bar-pos", "Point of sale"], ["sa-bar-online", "Online shop"]]} />
                  </>
                ) : (
                  <p className="sa-empty">No sales in this period yet.</p>
                )}
              </section>

              <section className="sa-card">
                <h2>Growth</h2>
                {hasGrowth ? (
                  <>
                    <GrowthChart monthly={monthly} />
                    <Legend items={[["sa-bar-pos", "New businesses"], ["sa-bar-online", "New users"]]} />
                  </>
                ) : (
                  <p className="sa-empty">No new businesses or users in this period.</p>
                )}
              </section>

              <div className="sa-two">
                <section className="sa-card">
                  <h2>Top businesses, last 30 days</h2>
                  {data.top_businesses?.length ? (
                    <div className="sa-table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Business</th>
                            <th className="r">Sales</th>
                            <th className="r">Revenue</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.top_businesses.map((b) => (
                            <tr key={b.id}>
                              <td>
                                {b.name}
                                {b.is_active === false ? <span className="sa-tag">inactive</span> : null}
                              </td>
                              <td className="r">{formatCount(b.sales)}</td>
                              <td className="r">{formatMoney(b.revenue)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="sa-empty">No business has made a sale in the last 30 days.</p>
                  )}
                </section>

                <div className="sa-stack">
                  <section className="sa-card">
                    <h2>Online orders by status</h2>
                    {data.online_orders_by_status?.length ? (
                      <div className="sa-table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>Status</th>
                              <th className="r">Orders</th>
                              <th className="r">Value</th>
                            </tr>
                          </thead>
                          <tbody>
                            {data.online_orders_by_status.map((row) => (
                              <tr key={row.status}>
                                <td>{titleCase(row.status)}</td>
                                <td className="r">{formatCount(row.orders)}</td>
                                <td className="r">{formatMoney(row.amount)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="sa-empty">No online orders yet.</p>
                    )}
                  </section>

                  <section className="sa-card">
                    <h2>Subscriptions</h2>
                    {data.subscriptions?.length ? (
                      <div className="sa-table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>Plan</th>
                              <th>Status</th>
                              <th className="r">Businesses</th>
                            </tr>
                          </thead>
                          <tbody>
                            {data.subscriptions.map((row) => (
                              <tr key={`${row.plan}-${row.status}`}>
                                <td>{titleCase(row.plan)}</td>
                                <td>{titleCase(row.status)}</td>
                                <td className="r">{formatCount(row.businesses)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="sa-empty">No subscriptions yet.</p>
                    )}
                  </section>
                </div>
              </div>
            </>
          ) : null}
        </div>
      </main>
    </div>
  );
}

const styles = `
.sa-layout { min-height: 100vh; display: flex; background: var(--background, #f8fafc); color: var(--text-primary, #0f172a); font-family: var(--font-family, Inter, sans-serif); }
.sa-sidebar { width: 240px; flex-shrink: 0; padding: 24px 14px; background: var(--sidebar-bg, #111827); color: var(--sidebar-text, #cbd5e1); }
.sa-brand { display: flex; align-items: center; gap: 11px; padding: 0 10px 24px; margin-bottom: 20px; border-bottom: 1px solid var(--sidebar-border, rgba(255,255,255,.1)); }
.sa-brand-icon { width: 38px; height: 38px; display: grid; place-items: center; border-radius: 11px; background: var(--primary, #635bff); color: #fff; font-weight: 800; }
.sa-brand strong { display: block; font-size: 17px; color: #fff; }
.sa-brand small { display: block; margin-top: 2px; font-size: 10px; letter-spacing: 1.2px; }
.sa-nav { display: flex; flex-direction: column; gap: 4px; }
.sa-nav a { display: flex; align-items: center; gap: 12px; padding: 11px 12px; border-radius: 9px; color: inherit; text-decoration: none; font-size: 13px; font-weight: 600; }
.sa-nav a:hover, .sa-nav a.active { color: #fff; background: var(--sidebar-hover, rgba(255,255,255,.08)); }
.sa-main { flex: 1; min-width: 0; }
.sa-content { max-width: 1280px; margin: 0 auto; padding: 28px 24px 48px; }
.sa-heading { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; margin-bottom: 20px; }
.sa-heading h1 { margin: 0; font-size: 24px; }
.sa-heading p { margin: 6px 0 0; color: var(--text-muted, #64748b); font-size: 13px; max-width: 60ch; }
.sa-periods { display: inline-flex; border: 1px solid var(--border, #e7eaf0); border-radius: 10px; overflow: hidden; background: var(--surface, #fff); }
.sa-periods button { border: 0; background: transparent; padding: 9px 14px; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; color: inherit; }
.sa-periods button[aria-pressed="true"] { background: var(--primary, #635bff); color: #fff; }
.sa-alert { padding: 12px 14px; margin-bottom: 16px; border-radius: 10px; background: #fef3f2; color: #b42318; border: 1px solid #fecdca; font-size: 13px; }
.sa-alert button { margin-left: 8px; border: 0; background: none; color: inherit; text-decoration: underline; cursor: pointer; font: inherit; }
.sa-kpis { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 14px; margin-bottom: 18px; }
.sa-kpi { display: flex; flex-direction: column; gap: 4px; padding: 16px; border-radius: 14px; background: var(--surface, #fff); border: 1px solid var(--border, #e7eaf0); }
.sa-kpi span { font-size: 12px; font-weight: 700; color: var(--text-muted, #64748b); text-transform: uppercase; letter-spacing: .5px; }
.sa-kpi strong { font-size: 24px; line-height: 1.2; }
.sa-kpi small { font-size: 12px; color: var(--text-muted, #64748b); }
.sa-card { padding: 18px; margin-bottom: 18px; border-radius: 14px; background: var(--surface, #fff); border: 1px solid var(--border, #e7eaf0); }
.sa-card h2 { margin: 0 0 14px; font-size: 15px; }
.sa-two { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; align-items: start; }
.sa-two .sa-card { margin-bottom: 0; }
.sa-stack { display: grid; gap: 18px; }
.sa-chart { width: 100%; height: auto; display: block; }
.sa-axis { stroke: var(--border-strong, #d8dee9); stroke-width: 1; }
.sa-grid { stroke: var(--border, #e7eaf0); stroke-dasharray: 4 4; }
.sa-tick, .sa-label { fill: var(--text-muted, #64748b); font-size: 11px; }
.sa-bar-pos { fill: var(--primary, #635bff); }
.sa-bar-online { fill: var(--success, #16a36a); }
.sa-legend { display: flex; gap: 18px; flex-wrap: wrap; margin-top: 10px; font-size: 12px; color: var(--text-muted, #64748b); }
.sa-legend i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 6px; vertical-align: -1px; }
.sa-legend i.sa-bar-pos { background: var(--primary, #635bff); }
.sa-legend i.sa-bar-online { background: var(--success, #16a36a); }
.sa-table-wrap { overflow-x: auto; }
.sa-card table { width: 100%; border-collapse: collapse; font-size: 13px; }
.sa-card th, .sa-card td { padding: 9px 8px; text-align: left; border-bottom: 1px solid var(--border, #e7eaf0); }
.sa-card th { font-size: 11px; text-transform: uppercase; letter-spacing: .5px; color: var(--text-muted, #64748b); }
.sa-card .r { text-align: right; font-variant-numeric: tabular-nums; }
.sa-tag { margin-left: 8px; padding: 2px 7px; border-radius: 999px; background: var(--surface-hover, #f1f5f9); color: var(--text-muted, #64748b); font-size: 11px; }
.sa-empty { margin: 0; padding: 18px 4px; color: var(--text-muted, #64748b); font-size: 13px; }
@media (max-width: 900px) {
  .sa-layout { flex-direction: column; }
  .sa-sidebar { width: auto; padding: 14px; }
  .sa-brand { padding-bottom: 12px; margin-bottom: 10px; }
  .sa-nav { flex-direction: row; flex-wrap: wrap; }
  .sa-two { grid-template-columns: 1fr; }
  .sa-content { padding: 20px 16px 40px; }
}
`;
