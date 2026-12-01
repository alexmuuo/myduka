import { Link, useLocation } from "react-router-dom";
import { useTheme } from "../context/ThemeContext";

// Header for the MyDuka platform pages (home, about, terms, privacy).
// Shop pages use Navbar.jsx; admin, cashier and super admin have their own.
// Colours come only from src/styles/theme.css.

const THEME_CYCLE = ["light", "dark", "system"];
const THEME_ICON = {
  light: "bi-sun-fill",
  dark: "bi-moon-stars-fill",
  system: "bi-display",
};
const THEME_LABEL = { light: "Light", dark: "Dark", system: "System" };

export function ThemeToggle() {
  const { themePreference, setTheme } = useTheme();
  const current = THEME_CYCLE.includes(themePreference)
    ? themePreference
    : "system";
  const next = THEME_CYCLE[(THEME_CYCLE.indexOf(current) + 1) % THEME_CYCLE.length];

  return (
    <button
      type="button"
      className="md-platform-theme"
      onClick={() => setTheme(next)}
      aria-label={`Appearance: ${THEME_LABEL[current]}. Switch to ${THEME_LABEL[next]}.`}
      title={`Appearance: ${THEME_LABEL[current]}`}
    >
      <i className={`bi ${THEME_ICON[current]}`} aria-hidden="true" />
    </button>
  );
}

export default function PlatformHeader() {
  const { pathname } = useLocation();
  const onHome = pathname === "/";

  return (
    <header className="md-platform-header">
      <style>{styles}</style>

      <div className="md-platform-inner">
        <Link to="/" className="md-platform-logo">
          <span className="md-platform-logo-icon">
            <i className="bi bi-shop" aria-hidden="true" />
          </span>
          MyDuka
        </Link>

        <nav className="md-platform-links" aria-label="MyDuka">
          {onHome ? (
            <>
              <a href="#features">Features</a>
              <a href="#how-it-works">How it works</a>
            </>
          ) : (
            <>
              <Link to="/#features">Features</Link>
              <Link to="/#how-it-works">How it works</Link>
            </>
          )}
          <Link to="/about">About</Link>
        </nav>

        <div className="md-platform-actions">
          <ThemeToggle />
          <Link to="/admin-login" className="md-platform-btn md-platform-btn-outline">
            Log in
          </Link>
          <Link to="/business-register" className="md-platform-btn md-platform-btn-primary">
            Get started
          </Link>
        </div>
      </div>
    </header>
  );
}

export const platformStyles = `
.md-platform-logo {
  display: flex;
  align-items: center;
  gap: 10px;
  text-decoration: none;
  color: var(--text-primary);
  font-size: 25px;
  font-weight: 800;
  letter-spacing: -1px;
}
.md-platform-logo:hover { color: var(--text-primary); }
.md-platform-logo-icon {
  width: 39px;
  height: 39px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 12px;
  background: var(--primary);
  color: var(--text-inverse);
  font-size: 21px;
}
.md-platform-inner {
  width: min(1160px, calc(100% - 40px));
  min-height: 76px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
}
`;

const styles = `
${platformStyles}
.md-platform-header {
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  color: var(--text-primary);
}
.md-platform-links {
  display: flex;
  align-items: center;
  gap: 30px;
}
.md-platform-links a {
  color: var(--text-secondary);
  text-decoration: none;
  font-size: 14px;
  font-weight: 600;
}
.md-platform-links a:hover { color: var(--primary); }
.md-platform-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}
.md-platform-theme {
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  color: var(--text-secondary);
  cursor: pointer;
  font-size: 16px;
}
.md-platform-theme:hover { border-color: var(--primary); color: var(--primary); }
.md-platform-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 11px 20px;
  border: 1px solid transparent;
  border-radius: 9px;
  text-decoration: none;
  font-size: 14px;
  font-weight: 700;
  white-space: nowrap;
  transition: 0.2s ease;
}
.md-platform-btn-primary { background: var(--primary); color: var(--text-inverse); }
.md-platform-btn-primary:hover { background: var(--primary-hover); color: var(--text-inverse); }
.md-platform-btn-outline { border-color: var(--border); background: var(--surface); color: var(--text-primary); }
.md-platform-btn-outline:hover { border-color: var(--primary); color: var(--primary); }
@media (max-width: 760px) {
  .md-platform-links { display: none; }
}
@media (max-width: 600px) {
  .md-platform-inner { width: calc(100% - 30px); min-height: 68px; gap: 8px; }
  .md-platform-actions { gap: 7px; }
  .md-platform-btn { padding: 9px 12px; font-size: 12px; }
  .md-platform-theme { width: 36px; height: 36px; }
  .md-platform-logo { font-size: 21px; }
  .md-platform-logo-icon { width: 34px; height: 34px; }
}
@media (max-width: 380px) {
  .md-platform-btn-outline { display: none; }
}
`;
