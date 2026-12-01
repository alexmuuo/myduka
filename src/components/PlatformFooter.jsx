import { Link } from "react-router-dom";
import { platformStyles } from "./PlatformHeader";

// Footer for the MyDuka platform pages (home, about, terms, privacy).

export default function PlatformFooter() {
  return (
    <footer className="md-platform-footer">
      <style>{styles}</style>

      <div className="md-platform-footer-inner">
        <Link to="/" className="md-platform-logo">
          <span className="md-platform-logo-icon">
            <i className="bi bi-shop" aria-hidden="true" />
          </span>
          MyDuka
        </Link>

        <p>© {new Date().getFullYear()} MyDuka. All rights reserved.</p>

        <nav className="md-platform-footer-links" aria-label="Footer">
          <Link to="/about">About</Link>
          <Link to="/terms">Terms</Link>
          <Link to="/privacy">Privacy</Link>
          <Link to="/admin-login">Log in</Link>
          <Link to="/business-register">Create a shop</Link>
        </nav>
      </div>
    </footer>
  );
}

const styles = `
${platformStyles}
.md-platform-footer {
  border-top: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-secondary);
  padding: 27px 0;
}
.md-platform-footer-inner {
  width: min(1160px, calc(100% - 40px));
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 20px;
}
.md-platform-footer .md-platform-logo { font-size: 20px; }
.md-platform-footer .md-platform-logo-icon { width: 32px; height: 32px; font-size: 17px; }
.md-platform-footer p { margin: 0; font-size: 12px; color: var(--text-secondary); }
.md-platform-footer-links { display: flex; flex-wrap: wrap; gap: 8px 22px; }
.md-platform-footer-links a {
  color: var(--text-secondary);
  text-decoration: none;
  font-size: 12px;
  font-weight: 600;
}
.md-platform-footer-links a:hover { color: var(--primary); }
@media (max-width: 600px) {
  .md-platform-footer-inner { width: calc(100% - 30px); justify-content: center; text-align: center; }
  .md-platform-footer-links { justify-content: center; }
}
`;
