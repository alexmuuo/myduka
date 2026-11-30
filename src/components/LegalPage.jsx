import { Link } from "react-router-dom";

// Shared frame for the plain-text public pages (About, Privacy, Terms).

const LINKS = [
  { to: "/about", label: "About" },
  { to: "/terms", label: "Terms of use" },
  { to: "/privacy", label: "Privacy policy" },
];

export default function LegalPage({ title, updated, children }) {
  return (
    <main className="legal-page">
      <style>{styles}</style>
      <article className="legal-card">
        <h1>{title}</h1>
        {updated ? <p className="legal-updated">Last updated {updated}</p> : null}
        {children}
      </article>
      <nav className="legal-links" aria-label="Legal">
        {LINKS.map((link) => (
          <Link key={link.to} to={link.to}>
            {link.label}
          </Link>
        ))}
      </nav>
    </main>
  );
}

const styles = `
.legal-page { min-height: 70vh; padding: 40px 16px 56px; background: var(--background, #f6f7fb); color: var(--text-primary, #172033); font-family: var(--font-family, Inter, sans-serif); }
.legal-card { max-width: 760px; margin: 0 auto; padding: 36px clamp(20px, 5vw, 48px); border-radius: 18px; background: var(--surface, #fff); border: 1px solid var(--border, #e7eaf0); box-shadow: var(--shadow-md, 0 4px 12px rgba(15,23,42,.05)); }
.legal-card h1 { margin: 0 0 6px; font-size: clamp(26px, 4vw, 34px); letter-spacing: -0.02em; }
.legal-card h2 { margin: 28px 0 8px; font-size: 17px; }
.legal-card p, .legal-card li { font-size: 14.5px; line-height: 1.75; color: var(--text-secondary, #64748b); }
.legal-card ul { padding-left: 20px; margin: 8px 0; }
.legal-card a { color: var(--primary, #635bff); }
.legal-updated { margin: 0 0 20px; font-size: 13px !important; color: var(--text-muted, #94a3b8) !important; }
.legal-links { display: flex; justify-content: center; gap: 22px; flex-wrap: wrap; margin-top: 22px; font-size: 13px; }
.legal-links a { color: var(--text-secondary, #64748b); text-decoration: none; font-weight: 600; }
.legal-links a:hover { color: var(--primary, #635bff); }
`;
