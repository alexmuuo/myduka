import SuperAdminShell from "./SuperAdminShell";

// Honest placeholder for Super Admin areas that have no data behind them yet.
export default function ComingSoon({ title, subtitle, children }) {
  return (
    <SuperAdminShell title={title} subtitle={subtitle}>
      <section className="sa-card" style={{ textAlign: "center", padding: "48px 24px" }}>
        <h2 style={{ fontSize: 17, marginBottom: 8 }}>Not available yet</h2>
        <p className="sa-empty" style={{ maxWidth: 520, margin: "0 auto" }}>
          {children}
        </p>
      </section>
    </SuperAdminShell>
  );
}
