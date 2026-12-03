import { NavLink } from "react-router-dom";

// Shared frame for the Super Admin pages: sidebar, page heading and the common
// card, table, KPI and message styles. Pages only add their own content.

const NAVIGATION = [
  { label: "Overview", path: "/superadmin/dashboard", icon: "◫" },
  { label: "Businesses", path: "/superadmin/businesses", icon: "▦" },
  { label: "Users", path: "/superadmin/users", icon: "♙" },
  { label: "Subscriptions", path: "/superadmin/subscriptions", icon: "▤" },
  { label: "Plans", path: "/superadmin/plans", icon: "◈" },
  { label: "Analytics", path: "/superadmin/analytics", icon: "▥" },
  { label: "Support", path: "/superadmin/support", icon: "✉" },
  { label: "Notifications", path: "/superadmin/notifications", icon: "◔" },
  { label: "Audit Logs", path: "/superadmin/audit-logs", icon: "◷" },
  { label: "Settings", path: "/superadmin/settings", icon: "⚙" },
  { label: "My profile", path: "/superadmin/profile", icon: "☺" },
];

export function Kpi({ label, value, hint }) {
  return (
    <div className="sa-kpi">
      <span>{label}</span>
      <strong>{value}</strong>
      {hint ? <small>{hint}</small> : null}
    </div>
  );
}

export default function SuperAdminShell({ title, subtitle, actions, children }) {
  return (
    <div className="sa-layout">
      <style>{shellStyles}</style>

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
              <h1>{title}</h1>
              {subtitle ? <p>{subtitle}</p> : null}
            </div>
            {actions || null}
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}

const shellStyles = `
.sa-layout { min-height: 100vh; display: flex; background: var(--background); color: var(--text-primary); font-family: var(--font-family, Inter, sans-serif); }
.sa-sidebar { width: 240px; flex-shrink: 0; padding: 24px 14px; background: var(--sidebar-background); color: var(--sidebar-text); border-right: 1px solid var(--sidebar-border); }
.sa-brand { display: flex; align-items: center; gap: 11px; padding: 0 10px 24px; margin-bottom: 20px; border-bottom: 1px solid var(--sidebar-border); }
.sa-brand-icon { width: 38px; height: 38px; display: grid; place-items: center; border-radius: 11px; background: var(--primary); color: var(--text-inverse); font-weight: 800; }
.sa-brand strong { display: block; font-size: 17px; color: var(--text-primary); }
.sa-brand small { display: block; margin-top: 2px; font-size: 10px; letter-spacing: 1.2px; }
.sa-nav { display: flex; flex-direction: column; gap: 4px; }
.sa-nav a { display: flex; align-items: center; gap: 12px; padding: 11px 12px; border-radius: 9px; color: inherit; text-decoration: none; font-size: 13px; font-weight: 600; }
.sa-nav a.active { box-shadow: inset 3px 0 0 var(--primary); }
.sa-nav a:hover, .sa-nav a.active { color: var(--sidebar-text-active); background: var(--sidebar-hover); }
.sa-main { flex: 1; min-width: 0; }
.sa-content { max-width: 1280px; margin: 0 auto; padding: 28px 24px 48px; }
.sa-heading { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; margin-bottom: 20px; }
.sa-heading h1 { margin: 0; font-size: 24px; }
.sa-heading p { margin: 6px 0 0; color: var(--text-muted); font-size: 13px; max-width: 60ch; }
.sa-alert { padding: 12px 14px; margin-bottom: 16px; border-radius: 10px; background: var(--danger-bg); color: var(--danger); border: 1px solid var(--danger-bg); font-size: 13px; }
.sa-alert button { margin-left: 8px; border: 0; background: none; color: inherit; text-decoration: underline; cursor: pointer; font: inherit; }
.sa-kpis { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 14px; margin-bottom: 18px; }
.sa-kpi { display: flex; flex-direction: column; gap: 4px; padding: 16px; border-radius: 14px; background: var(--surface); border: 1px solid var(--border); }
.sa-kpi span { font-size: 12px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: .5px; }
.sa-kpi strong { font-size: 24px; line-height: 1.2; }
.sa-kpi small { font-size: 12px; color: var(--text-muted); }
.sa-card { padding: 18px; margin-bottom: 18px; border-radius: 14px; background: var(--surface); border: 1px solid var(--border); }
.sa-card h2 { margin: 0 0 14px; font-size: 15px; }
.sa-table-wrap { overflow-x: auto; }
.sa-card table { width: 100%; border-collapse: collapse; font-size: 13px; }
.sa-card th, .sa-card td { padding: 9px 8px; text-align: left; border-bottom: 1px solid var(--border); vertical-align: middle; }
.sa-card th { font-size: 11px; text-transform: uppercase; letter-spacing: .5px; color: var(--text-muted); white-space: nowrap; }
.sa-card .r { text-align: right; font-variant-numeric: tabular-nums; }
.sa-sub { display: block; color: var(--text-muted); font-size: 12px; }
.sa-tag { margin-left: 8px; padding: 2px 8px; border-radius: 999px; background: var(--surface-hover); color: var(--text-muted); font-size: 11px; font-weight: 600; white-space: nowrap; }
.sa-tag.ok { background: var(--success-bg); color: var(--success); margin-left: 0; }
.sa-tag.warn { background: var(--danger-bg); color: var(--danger); margin-left: 0; }
.sa-btn { border: 1px solid var(--border-strong); background: var(--surface); color: inherit; border-radius: 8px; padding: 7px 12px; font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
.sa-btn:disabled { opacity: .55; cursor: not-allowed; }
.sa-btn.danger { color: var(--danger); border-color: var(--danger-bg); }
.sa-btn.primary { background: var(--primary); border-color: var(--primary); color: var(--text-inverse); }
.sa-empty { margin: 0; padding: 18px 4px; color: var(--text-muted); font-size: 13px; }
@media (max-width: 900px) {
  .sa-layout { flex-direction: column; }
  .sa-sidebar { width: auto; padding: 14px; }
  .sa-brand { padding-bottom: 12px; margin-bottom: 10px; }
  .sa-nav { flex-direction: row; flex-wrap: wrap; }
  .sa-content { padding: 20px 16px 40px; }
}
`;
