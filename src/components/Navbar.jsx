import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { STORE_NAME } from "../config/store";
import { useCart } from "../context/CartContext";
import { clearCustomerSession, readCustomerSession } from "../api/storefrontApi";
import { ThemeToggle } from "./PlatformHeader";

// Navigation for a shop (a customer's view of one business): /s/<slug>/*,
// cart, checkout and wishlist. Customers sign in per shop at /s/<slug>/account.
// Colours come only from src/styles/theme.css.

const styles = `
.md-customer-header {
  position: sticky;
  top: 0;
  z-index: 100;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  color: var(--text-primary);
}
.md-customer-header * { box-sizing: border-box; }
.md-customer-header button,
.md-customer-header a { font: inherit; }
.md-customer-topbar {
  padding: 8px 20px;
  background: var(--secondary);
  color: var(--text-inverse);
  text-align: center;
  font-size: 11px;
  letter-spacing: .2px;
}
.md-customer-nav {
  position: relative;
  width: min(1280px, 100%);
  min-height: 75px;
  margin: auto;
  padding: 12px 24px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 25px;
}
.md-customer-brand {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
  color: var(--text-primary);
  text-decoration: none;
}
.md-customer-brand-mark {
  width: 43px;
  height: 43px;
  flex-shrink: 0;
  display: grid;
  place-items: center;
  border-radius: 12px;
  background: var(--primary);
  color: var(--text-inverse);
  font-size: 21px;
}
.md-customer-brand-name {
  display: block;
  font-size: 19px;
  font-weight: 850;
  letter-spacing: -.5px;
}
.md-customer-brand-caption {
  display: block;
  margin-top: 2px;
  color: var(--text-muted);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 1px;
}
.md-customer-links {
  display: flex;
  align-items: center;
  gap: 23px;
}
.md-customer-links a {
  color: var(--text-secondary);
  text-decoration: none;
  font-size: 13px;
  font-weight: 650;
  white-space: nowrap;
}
.md-customer-links a:hover,
.md-customer-links a.active { color: var(--primary); }
.md-customer-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}
.md-customer-cart {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  min-height: 42px;
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--primary);
  color: var(--text-inverse) !important;
  text-decoration: none;
  font-size: 12px;
  font-weight: 800;
  white-space: nowrap;
}
.md-customer-cart:hover { background: var(--primary-hover); }
.md-customer-cart-count {
  min-width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  padding: 0 5px;
  border-radius: 20px;
  background: var(--surface);
  color: var(--primary);
  font-size: 10px;
}
.md-customer-signin {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  max-width: 190px;
  padding: 11px 15px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  color: var(--text-primary);
  text-decoration: none;
  font-size: 12px;
  font-weight: 750;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.md-customer-signin:hover {
  border-color: var(--primary);
  color: var(--primary);
}
.md-customer-mobile-toggle {
  display: none;
  width: 40px;
  height: 40px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  color: var(--text-primary);
  cursor: pointer;
  font-size: 20px;
}
.md-customer-mobile-panel { display: contents; }
.md-customer-mobile-links { display: none; }
@media (max-width: 1000px) {
  .md-customer-nav { gap: 14px; padding: 12px 18px; }
  .md-customer-links { gap: 13px; }
  .md-customer-links a { font-size: 12px; }
}
@media (max-width: 760px) {
  .md-customer-nav { min-height: 67px; padding: 10px 15px; }
  .md-customer-brand-caption { display: none; }
  .md-customer-brand-name { font-size: 17px; }
  .md-customer-brand-mark { width: 39px; height: 39px; }
  .md-customer-mobile-toggle { display: grid; place-items: center; }
  .md-customer-links { display: none; }
  .md-customer-signin { display: none; }
  .md-customer-mobile-panel {
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    display: none;
    padding: 12px 16px 17px;
    border-top: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
    background: var(--surface);
    box-shadow: var(--shadow-md);
  }
  .md-customer-mobile-panel.open { display: block; }
  .md-customer-mobile-links {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 5px;
  }
  .md-customer-mobile-links a {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 12px 9px;
    border-radius: 8px;
    color: var(--text-secondary);
    text-decoration: none;
    font-size: 12px;
    font-weight: 700;
  }
  .md-customer-mobile-links a:hover,
  .md-customer-mobile-links a.active {
    background: var(--primary-light);
    color: var(--primary);
  }
}
@media (max-width: 390px) {
  .md-customer-nav { padding: 9px 11px; gap: 8px; }
  .md-customer-actions { gap: 6px; }
  .md-customer-cart { padding: 9px; gap: 6px; }
  .md-customer-cart-label { display: none; }
  .md-customer-brand-name { font-size: 15px; }
}
`;

const readableStoreName = (slug) =>
  (slug || "")
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

function Navbar() {
  const { cartCount, activeStoreSlug } = useCart();
  const location = useLocation();
  const navigate = useNavigate();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [session, setSession] = useState(null);

  const storeSlug = activeStoreSlug || "";
  const storeHome = storeSlug ? `/s/${encodeURIComponent(storeSlug)}` : "/";
  const accountPath = storeSlug ? `${storeHome}/account` : null;
  const storeName = storeSlug ? readableStoreName(storeSlug) : STORE_NAME;

  const isActive = (path) =>
    location.pathname === path ||
    (path !== "/" && location.pathname.startsWith(path));

  const links = [
    { label: "Home", path: storeHome, icon: "bi-house" },
    {
      label: "Shop",
      path: storeSlug ? `${storeHome}#products` : "/",
      icon: "bi-shop",
    },
    { label: "Wishlist", path: "/wishlist", icon: "bi-heart" },
    ...(accountPath
      ? [{ label: "My orders", path: accountPath, icon: "bi-receipt" }]
      : []),
  ];

  // The sign-in state belongs to the shop being viewed. Read it again whenever
  // the page changes (sign-in and sign-out both navigate) or storage changes.
  useEffect(() => {
    const refresh = () => setSession(readCustomerSession(storeSlug));

    refresh();
    window.addEventListener("storage", refresh);

    return () => window.removeEventListener("storage", refresh);
  }, [storeSlug, location.pathname]);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname, location.search]);

  const customerName = session?.customer?.name || "";
  const signInLabel = session ? customerName.split(" ")[0] || "My account" : "Sign in";

  const handleSignOut = () => {
    clearCustomerSession(storeSlug);
    setSession(null);
    setMobileMenuOpen(false);
    navigate(storeHome);
  };

  return (
    <header className="md-customer-header">
      <style>{styles}</style>

      <div className="md-customer-topbar">
        Welcome to {storeName} · A better way to shop
      </div>

      <nav className="md-customer-nav" aria-label="Shop navigation">
        <Link className="md-customer-brand" to={storeHome}>
          <span className="md-customer-brand-mark">
            <i className="bi bi-shop" aria-hidden="true" />
          </span>

          <span>
            <span className="md-customer-brand-name">{storeName}</span>
            <span className="md-customer-brand-caption">
              POWERED BY {STORE_NAME.toUpperCase()}
            </span>
          </span>
        </Link>

        <div className="md-customer-links">
          {links.map((link) => (
            <Link
              key={link.label}
              to={link.path}
              className={isActive(link.path.split("#")[0]) ? "active" : ""}
            >
              {link.label}
            </Link>
          ))}
        </div>

        <div className="md-customer-actions">
          <ThemeToggle />

          <Link
            to="/cart"
            className="md-customer-cart"
            aria-label={`Shopping cart, ${cartCount} items`}
          >
            <i className="bi bi-bag" aria-hidden="true" />
            <span className="md-customer-cart-label">Cart</span>
            <span className="md-customer-cart-count">
              {cartCount > 99 ? "99+" : cartCount}
            </span>
          </Link>

          {accountPath && (
            <Link to={accountPath} className="md-customer-signin">
              <i className="bi bi-person" aria-hidden="true" />
              {signInLabel}
            </Link>
          )}

          <button
            type="button"
            className="md-customer-mobile-toggle"
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((current) => !current)}
          >
            <i
              className={`bi ${mobileMenuOpen ? "bi-x-lg" : "bi-list"}`}
              aria-hidden="true"
            />
          </button>
        </div>

        <div
          className={`md-customer-mobile-panel ${mobileMenuOpen ? "open" : ""}`}
        >
          <div className="md-customer-mobile-links">
            {links.map((link) => (
              <Link
                key={link.label}
                to={link.path}
                className={isActive(link.path.split("#")[0]) ? "active" : ""}
              >
                <i className={`bi ${link.icon}`} aria-hidden="true" />
                {link.label}
              </Link>
            ))}

            {accountPath && (
              <Link to={accountPath}>
                <i className="bi bi-person" aria-hidden="true" />
                {session ? "My account" : "Sign in"}
              </Link>
            )}

            {session && (
              <a
                href={storeHome}
                onClick={(event) => {
                  event.preventDefault();
                  handleSignOut();
                }}
              >
                <i className="bi bi-box-arrow-right" aria-hidden="true" />
                Sign out
              </a>
            )}
          </div>
        </div>
      </nav>
    </header>
  );
}

export default Navbar;
