import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { STORE_NAME } from "../config/store";
import api from "../api/api";
import { supabase } from "../supabaseClient";
import { canAccess, clearBusinessAccessCache } from "../access/businessAccess";
import useBusinessAccess from "../access/useBusinessAccess";
import ThemeSwitcher from "./ThemeSwitcher";

// The permission a member needs to see each menu entry. Entries that are not
// listed are open to every member. The backend enforces the same rules on
// every request, so this only keeps the menu honest.
const ITEM_PERMISSIONS = {
  "/admin/products": "products.view",
  "/admin/categories": "products.create",
  "/admin/inventory": "inventory.view",
  "/admin/stock-history": "inventory.view",
  "/admin/stock-transfers": "inventory.transfer",
  "/admin/branches": "branches.view",
  "/admin/orders": "orders.view",
  "/admin/sales": "sales.view",
  "/admin/pos-sales": "sales.view",
  "/admin/deliveries": "orders.view",
  "/admin/payments": "payments.view",
  "/admin/reports": "reports.view",
  "/admin/customers": "customers.view",
  "/admin/cashiers": "staff.view",
  "/admin/subscription": "business.view",
  "/admin/support": "settings.view",
};

const SETTINGS_PERMISSION = "settings.view";

const ROLE_LABELS = {
  owner: "Business owner",
  admin: "Manager",
  manager: "Manager",
  cashier: "Cashier",
};

// Drop dividers that would sit first, last, or next to another divider after
// some entries were hidden.
function tidyDividers(items) {
  const tidy = [];

  items.forEach((item) => {
    if (item.divider && (tidy.length === 0 || tidy[tidy.length - 1].divider)) {
      return;
    }
    tidy.push(item);
  });

  if (tidy.length && tidy[tidy.length - 1].divider) tidy.pop();

  return tidy;
}

function initialsOf(name) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

const NAV_GROUPS = [
  {
    label: "Inventory",
    icon: "bi-box-seam",
    paths: [
      "/admin/products",
      "/admin/categories",
      "/admin/inventory",
      "/admin/stock-history",
      "/admin/stock-transfers",
      "/admin/branches",
    ],
    items: [
      { label: "Products", path: "/admin/products", icon: "bi-box" },
      { label: "Categories", path: "/admin/categories", icon: "bi-tags" },
      {
        label: "Stock Management",
        path: "/admin/inventory",
        icon: "bi-clipboard-data",
        lowStock: true,
      },
      {
        label: "Stock History",
        path: "/admin/stock-history",
        icon: "bi-clock-history",
      },
      {
        label: "Stock Transfers",
        path: "/admin/stock-transfers",
        icon: "bi-arrow-left-right",
      },
      { divider: true },
      { label: "Branches", path: "/admin/branches", icon: "bi-shop" },
    ],
  },
  {
    label: "Transactions",
    icon: "bi-receipt",
    paths: [
      "/admin/orders",
      "/admin/sales",
      "/admin/pos-sales",
      "/admin/deliveries",
      "/admin/payments",
    ],
    items: [
      {
        label: "Website Orders",
        path: "/admin/orders",
        icon: "bi-cart3",
        pendingOrders: true,
      },
      {
        label: "Sales",
        path: "/admin/sales",
        icon: "bi-receipt",
      },
      {
        label: "POS Sales",
        path: "/admin/pos-sales",
        icon: "bi-cash-register",
        badge: "POS",
      },
      { divider: true },
      {
        label: "Deliveries",
        path: "/admin/deliveries",
        icon: "bi-truck",
      },
      {
        label: "Payments",
        path: "/admin/payments",
        icon: "bi-credit-card",
      },
    ],
  },
  {
    label: "Business",
    icon: "bi-grid",
    paths: [
      "/admin/reports",
      "/admin/customers",
      "/admin/cashiers",
      "/admin/subscription",
      "/admin/support",
    ],
    items: [
      {
        label: "Reports & Analytics",
        path: "/admin/reports",
        icon: "bi-graph-up-arrow",
      },
      {
        label: "Customers",
        path: "/admin/customers",
        icon: "bi-people",
      },
      {
        label: "Cashiers",
        path: "/admin/cashiers",
        icon: "bi-person-workspace",
      },
      { divider: true },
      {
        label: "Subscription & Billing",
        path: "/admin/subscription",
        icon: "bi-credit-card-2-front",
      },
      {
        label: "Help & Support",
        path: "/admin/support",
        icon: "bi-life-preserver",
      },
    ],
  },
];

function AdminNavbar() {
  const navigate = useNavigate();
  const location = useLocation();

  const [pendingOrderCount, setPendingOrderCount] = useState(0);
  const [alertPrefs, setAlertPrefs] = useState({ newOrders: true, lowStock: null });
  const [logoFailed, setLogoFailed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openGroup, setOpenGroup] = useState(null);
  const [settling, setSettling] = useState(false);
  const navRef = useRef(null);

  // ---------------------------------------------------------
  // WHO IS SIGNED IN, AND WHAT THEY MAY OPEN
  // ---------------------------------------------------------

  const { ready, access } = useBusinessAccess();

  const businessName = access?.businessName || STORE_NAME || "MyDuka";
  const logoUrl = logoFailed ? "" : access?.logoUrl || "";

  const userName = access?.user?.name || access?.user?.email || "";
  const userInitials = access?.user?.name ? initialsOf(access.user.name) : "";
  const roleLabel = ROLE_LABELS[access?.role] || "";

  const canSeeSettings = ready && canAccess(access, SETTINGS_PERMISSION);
  const canSeeOrders = ready && canAccess(access, "orders.view");

  // Until the first answer arrives only the dashboard is listed, so a role
  // with fewer rights never sees entries appear and then vanish.
  const visibleGroups = useMemo(() => {
    if (!ready) return [];

    return NAV_GROUPS.map((group) => ({
      ...group,
      items: tidyDividers(
        group.items.filter(
          (item) =>
            item.divider || canAccess(access, ITEM_PERMISSIONS[item.path])
        )
      ),
    })).filter((group) => group.items.some((item) => !item.divider));
  }, [ready, access]);

  // ---------------------------------------------------------
  // ACTIVE ROUTES
  // ---------------------------------------------------------

  const isActive = (path) => {
    if (path === "/admin") {
      return location.pathname === "/admin";
    }

    return (
      location.pathname === path ||
      location.pathname.startsWith(`${path}/`)
    );
  };

  const isGroupActive = (group) =>
    group.paths.some((path) => isActive(path));

  // ---------------------------------------------------------
  // PENDING ONLINE ORDERS (awaiting the owner's confirmation)
  // ---------------------------------------------------------

  useEffect(() => {
    if (!ready) return undefined;

    let cancelled = false;

    const loadPendingOrders = async () => {
      const businessId = localStorage.getItem("mydukaBusinessId");

      if (!businessId || document.hidden) return;

      // Which alerts the owner switched on (Settings > Notification
      // preferences) and the low-stock count. Quiet on failure: the badges
      // are a convenience and the next poll tries again.
      try {
        const response = await api.get(`/businesses/${businessId}/alerts`);

        if (!cancelled) {
          const low = response.data?.low_stock;

          setAlertPrefs({
            newOrders: response.data?.new_orders?.enabled !== false,
            lowStock: low?.enabled ? Number(low.count) || 0 : null,
          });
        }
      } catch {
        if (!cancelled) setAlertPrefs({ newOrders: true, lowStock: null });
      }

      if (!canSeeOrders) return;

      try {
        const response = await api.get(
          `/businesses/${businessId}/orders/summary`
        );

        if (!cancelled) {
          setPendingOrderCount(
            Number(response.data?.summary?.pending) || 0
          );
        }
      } catch {
        if (!cancelled) setPendingOrderCount(0);
      }
    };

    loadPendingOrders();

    const interval = setInterval(loadPendingOrders, 30000);
    document.addEventListener("visibilitychange", loadPendingOrders);

    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", loadPendingOrders);
    };
  }, [ready, canSeeOrders, location.pathname]);

  const shownPendingCount =
    canSeeOrders && alertPrefs.newOrders ? pendingOrderCount : 0;
  const shownLowStockCount = alertPrefs.lowStock || 0;

  // ---------------------------------------------------------
  // MENU STATE (React owns it, so it behaves the same on a phone and a laptop)
  // ---------------------------------------------------------

  // After a page change close everything, and keep hover menus shut for a
  // moment so the one the pointer is resting on does not pop back open.
  useEffect(() => {
    setMobileOpen(false);
    setOpenGroup(null);
    setSettling(true);
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const timer = setTimeout(() => setSettling(false), 450);
    return () => clearTimeout(timer);
  }, [location.pathname]);

  // While the phone menu is open the page behind it must not scroll.
  useEffect(() => {
    if (!mobileOpen) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [mobileOpen]);

  // Close an open menu on an outside tap or Escape.
  useEffect(() => {
    if (!openGroup && !mobileOpen) return undefined;

    const onPointerDown = (event) => {
      if (navRef.current && !navRef.current.contains(event.target)) {
        setOpenGroup(null);
        setMobileOpen(false);
      }
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setOpenGroup(null);
        setMobileOpen(false);
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openGroup, mobileOpen]);

  // ---------------------------------------------------------
  // LOGOUT
  // ---------------------------------------------------------

  const handleLogout = async () => {
    try {
      await supabase.auth.signOut();
    } catch (error) {
      // Clear this device's workspace even if the sign-out call fails.
      console.error("Sign out failed:", error);
    }

    clearBusinessAccessCache();
    localStorage.removeItem("adminToken");
    localStorage.removeItem("admin");
    localStorage.removeItem("mydukaBusinessId");
    localStorage.removeItem("mydukaBranchId");

    navigate("/admin-login", { replace: true });
  };

  // ---------------------------------------------------------
  // NAVIGATION CLASSES
  // ---------------------------------------------------------

  const normalLinkClass = (path) =>
    `nav-link md-admin-nav-link ${
      isActive(path) ? "active" : ""
    }`;

  const dropdownClass = (group) =>
    `nav-link md-admin-nav-link md-admin-dropdown-toggle ${
      isGroupActive(group) ? "active" : ""
    }`;

  const linkClass = (path) =>
    `dropdown-item md-admin-dropdown-item ${
      isActive(path) ? "active" : ""
    }`;

  // ---------------------------------------------------------
  // NAVBAR
  // ---------------------------------------------------------

  return (
    <>
      <nav
        ref={navRef}
        className={`navbar navbar-expand-xl sticky-top md-admin-navbar${settling ? " md-nav-settling" : ""}`}
      >
        <div className="container-fluid px-3 px-lg-4">

          {/* BRAND */}

          <Link to="/admin" className="navbar-brand md-admin-brand">
            <span className="md-admin-brand-icon">
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt=""
                  onError={() => setLogoFailed(true)}
                />
              ) : (
                <i className="bi bi-grid-1x2-fill" />
              )}
            </span>

            <span className="md-admin-brand-text">
              <span className="md-admin-brand-name" title={businessName}>
                {businessName}
              </span>

              <span className="md-admin-brand-label">
                ADMIN CONSOLE
              </span>
            </span>
          </Link>

          {/* MOBILE TOGGLE */}

          <button
            className="navbar-toggler md-admin-toggler"
            type="button"
            onClick={() => setMobileOpen((open) => !open)}
            aria-controls="adminNavbar"
            aria-expanded={mobileOpen}
            aria-label="Toggle administrator navigation"
          >
            <i className={`bi ${mobileOpen ? "bi-x-lg" : "bi-list"}`} aria-hidden="true" />
            <span className="md-admin-toggler-text">Menu</span>
          </button>

          {/* Dims the page behind the phone menu; a tap on it closes the menu. */}
          <div
            className={`md-admin-backdrop${mobileOpen ? " show" : ""}`}
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />

          {/* NAVIGATION */}

          <div
            className={`collapse navbar-collapse md-admin-collapse${mobileOpen ? " show" : ""}`}
            id="adminNavbar"
          >
            <div className="md-admin-drawer-head">
              <span className="md-admin-drawer-title">{businessName}</span>
              <button
                type="button"
                className="md-admin-drawer-close"
                onClick={() => setMobileOpen(false)}
                aria-label="Close menu"
              >
                <i className="bi bi-x-lg" aria-hidden="true" />
              </button>
            </div>

            <ul className="navbar-nav me-auto mb-2 mb-xl-0 md-admin-nav-list">

              {/* DASHBOARD */}

              <li className="nav-item">
                <Link
                  to="/admin"
                  className={normalLinkClass("/admin")}
                  aria-current={isActive("/admin") ? "page" : undefined}
                >
                  <i className="bi bi-speedometer2" />
                  <span>Dashboard</span>
                </Link>
              </li>

              {/* DROPDOWN GROUPS */}

              {visibleGroups.map((group) => (
                <li
                  className={`nav-item dropdown md-admin-nav-dropdown${openGroup === group.label ? " show" : ""}`}
                  key={group.label}
                >
                  <button
                    type="button"
                    className={dropdownClass(group)}
                    onClick={() =>
                      setOpenGroup((current) =>
                        current === group.label ? null : group.label
                      )
                    }
                    aria-haspopup="true"
                    aria-expanded={openGroup === group.label}
                  >
                    <i className={`bi ${group.icon}`} />

                    <span>{group.label}</span>

                    {group.items.some((item) => item.pendingOrders) &&
                      shownPendingCount > 0 && (
                        <>
                          <span
                            className="md-admin-unread-badge md-admin-group-badge"
                            aria-hidden="true"
                          >
                            {shownPendingCount > 99 ? "99+" : shownPendingCount}
                          </span>
                          <span className="visually-hidden">
                            {shownPendingCount} online orders waiting
                          </span>
                        </>
                      )}

                    {group.items.some((item) => item.lowStock) &&
                      shownLowStockCount > 0 && (
                        <>
                          <span
                            className="md-admin-unread-badge md-admin-group-badge"
                            aria-hidden="true"
                          >
                            {shownLowStockCount > 99 ? "99+" : shownLowStockCount}
                          </span>
                          <span className="visually-hidden">
                            {shownLowStockCount} products low on stock
                          </span>
                        </>
                      )}

                    <i className="bi bi-chevron-down md-admin-chevron" />
                  </button>

                  <ul
                    className={`dropdown-menu md-admin-dropdown${openGroup === group.label ? " show" : ""}`}
                  >

                    {group.items.map((item, index) => {
                      if (item.divider) {
                        return (
                          <li key={`${group.label}-divider-${index}`}>
                            <hr className="dropdown-divider" />
                          </li>
                        );
                      }

                      return (
                        <li key={item.path}>
                          <Link
                            to={item.path}
                            className={linkClass(item.path)}
                            aria-current={isActive(item.path) ? "page" : undefined}
                          >
                            <i className={`bi ${item.icon}`} />

                            <span>{item.label}</span>

                            {item.badge && (
                              <span className="md-admin-pos-badge">
                                {item.badge}
                              </span>
                            )}

                            {item.lowStock && shownLowStockCount > 0 && (
                              <span
                                className="md-admin-unread-badge"
                                title="Products at or below their reorder level"
                                aria-label={`${shownLowStockCount} products low on stock`}
                              >
                                {shownLowStockCount > 99
                                  ? "99+"
                                  : shownLowStockCount}
                              </span>
                            )}

                            {item.pendingOrders && shownPendingCount > 0 && (
                              <span
                                className="md-admin-unread-badge"
                                title="Online orders waiting for confirmation"
                                aria-label={`${shownPendingCount} online orders waiting for confirmation`}
                              >
                                {shownPendingCount > 99
                                  ? "99+"
                                  : shownPendingCount}
                              </span>
                            )}
                          </Link>
                        </li>
                      );
                    })}

                  </ul>
                </li>
              ))}

            </ul>

            {/* ACCOUNT AREA */}

            <div className="md-admin-account-area">

              <div className="md-admin-theme">
                <ThemeSwitcher />
              </div>

              <div className="md-admin-account-divider" />

              <Link
                to="/admin/profile"
                className={`md-admin-profile ${
                  isActive("/admin/profile") ? "active" : ""
                }`}
              >
                <div className="md-admin-avatar" aria-hidden="true">
                  {userInitials ? (
                    <span className="md-admin-initials">{userInitials}</span>
                  ) : (
                    <i className="bi bi-person-fill" />
                  )}
                </div>

                <div className="md-admin-profile-details">
                  <span className="md-admin-profile-name" title={userName}>
                    {userName || "My profile"}
                  </span>

                  {roleLabel && (
                    <span className="md-admin-profile-role">
                      {roleLabel}
                    </span>
                  )}
                </div>
              </Link>

              {canSeeSettings && (
                <Link
                  to="/admin/settings"
                  className={`md-admin-icon-button ${
                    isActive("/admin/settings") ? "active" : ""
                  }`}
                  title="Settings"
                  aria-label="Settings"
                  aria-current={isActive("/admin/settings") ? "page" : undefined}
                >
                  <i className="bi bi-gear" />
                </Link>
              )}

              <button
                type="button"
                className="md-admin-logout"
                onClick={handleLogout}
                title="Logout"
              >
                <i className="bi bi-box-arrow-right" />
                <span>Logout</span>
              </button>

            </div>
          </div>
        </div>
      </nav>

      {/* STYLES */}

      <style>{`

        /* =========================================
           MAIN NAVBAR
        ========================================= */

        .md-admin-navbar {
          min-height: 68px;
          padding: 8px 0;

          background: var(--surface);
          color: var(--text-primary);

          border-bottom: 1px solid var(--border);
          box-shadow: var(--shadow-sm);

          z-index: 1030;
        }

        /* =========================================
           BRAND
        ========================================= */

        .md-admin-brand {
          display: flex;
          align-items: center;
          gap: 10px;

          margin-right: 30px;

          color: var(--text-primary);
          text-decoration: none;
        }

        .md-admin-brand:hover {
          color: var(--text-primary);
        }

        .md-admin-brand-icon {
          width: 39px;
          height: 39px;
          overflow: hidden;

          display: flex;
          align-items: center;
          justify-content: center;

          border-radius: 11px;

          background: var(--primary);
          color: var(--text-inverse);

          font-size: 17px;
        }

        .md-admin-brand-icon img {
          width: 100%;
          height: 100%;
          object-fit: cover;
        }

        .md-admin-brand-text {
          min-width: 0;
          display: flex;
          flex-direction: column;
          line-height: 1.2;
        }

        .md-admin-brand-name {
          max-width: 190px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          color: var(--text-primary);

          font-size: 14px;
          font-weight: 800;
          letter-spacing: -0.3px;
        }

        .md-admin-brand-label {
          margin-top: 4px;

          color: var(--text-muted);

          font-size: 9px;
          font-weight: 750;
          letter-spacing: 1.2px;
        }

        /* =========================================
           MOBILE TOGGLER
        ========================================= */

        .md-admin-toggler {
          display: inline-flex;
          align-items: center;
          gap: 8px;

          min-height: 44px;
          margin-left: auto;
          padding: 8px 14px;

          border: 1px solid var(--border-strong, var(--border)) !important;
          border-radius: 12px;

          background: var(--surface-secondary, var(--surface));
          color: var(--text-primary);

          font-size: 14px;
          font-weight: 650;

          box-shadow: none !important;
          -webkit-tap-highlight-color: transparent;
        }

        .md-admin-toggler i {
          font-size: 20px;
          line-height: 1;
        }

        .md-admin-toggler:active {
          background: var(--surface-active, var(--surface-hover));
        }

        .md-admin-backdrop,
        .md-admin-drawer-head {
          display: none;
        }

        /* =========================================
           NAVIGATION
        ========================================= */

        .md-admin-nav-list {
          align-items: center;
          gap: 4px;
        }

        .md-admin-nav-link {
          min-height: 39px;

          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;

          padding: 9px 11px !important;

          border: 0;
          border-radius: 9px;

          background: transparent;

          color: var(--text-secondary, var(--text-muted)) !important;

          font-size: 12.5px;
          font-weight: 650;

          white-space: nowrap;

          transition:
            background 0.18s ease,
            color 0.18s ease;
        }

        .md-admin-nav-link > i:first-child {
          font-size: 15px;
        }

        .md-admin-nav-link:hover,
        .md-admin-nav-link.active,
        .md-admin-nav-link.show {
          background: var(--primary-light);
          color: var(--primary) !important;
        }

        .md-admin-chevron {
          margin-left: 2px;
          font-size: 9px;
          transition: transform 0.2s ease;
        }

        .md-admin-nav-dropdown:hover .md-admin-chevron,
        .md-admin-nav-dropdown:focus-within .md-admin-chevron,
        .md-admin-nav-dropdown .show + .md-admin-chevron {
          transform: rotate(180deg);
        }

        /* =========================================
           DROPDOWN MENUS
        ========================================= */

        .md-admin-dropdown {
          min-width: 235px;

          margin-top: 10px !important;
          padding: 7px;

          background: var(--surface);

          border: 1px solid var(--border);
          border-radius: 12px;

          box-shadow: var(--shadow-lg);

          opacity: 0;
          transform: translateY(5px);

          transition:
            opacity 0.16s ease,
            transform 0.16s ease;
        }

        /* Desktop: open automatically on hover */

        @media (min-width: 1200px) and (hover: hover) and (pointer: fine) {

          .md-admin-nav-dropdown:hover > .md-admin-dropdown {
            display: block;
            opacity: 1;
            transform: translateY(0);
            animation: mdDropdownEnter 0.17s ease both;
          }

          .md-admin-navbar.md-nav-settling .md-admin-nav-dropdown > .md-admin-dropdown {
            display: none !important;
          }

          /* The last menus open towards the left so they stay on screen. */
          .md-admin-nav-dropdown:nth-last-child(-n + 2) > .md-admin-dropdown {
            right: 0;
            left: auto;
          }

          .md-admin-nav-dropdown > .md-admin-dropdown.show {
            display: block;
            opacity: 1;
            transform: translateY(0);
          }
        }

        @keyframes mdDropdownEnter {
          from {
            opacity: 0;
            transform: translateY(7px);
          }

          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        .md-admin-dropdown-item {
          min-height: 39px;

          display: flex;
          align-items: center;
          gap: 10px;

          padding: 9px 11px;

          border-radius: 8px;

          color: var(--text-primary);

          font-size: 12.5px;
          font-weight: 550;

          transition:
            background 0.15s ease,
            color 0.15s ease;
        }

        .md-admin-dropdown-item > i {
          width: 17px;

          color: var(--text-muted);

          font-size: 15px;
        }

        .md-admin-dropdown-item:hover,
        .md-admin-dropdown-item.active {
          background: var(--primary-light);
          color: var(--primary);
        }

        .md-admin-dropdown-item.active > i,
        .md-admin-dropdown-item:hover > i {
          color: var(--primary);
        }

        .md-admin-dropdown .dropdown-divider {
          margin: 5px 3px;
          border-color: var(--border);
          opacity: 1;
        }

        .md-admin-pos-badge {
          margin-left: auto;

          padding: 3px 7px;

          border-radius: 5px;

          background: var(--success-bg);
          color: var(--success);

          font-size: 9px;
          font-weight: 800;
        }

        .md-admin-group-badge {
          margin-left: 6px;
        }

        .md-admin-unread-badge {
          margin-left: auto;

          min-width: 20px;
          height: 20px;

          display: inline-flex;
          align-items: center;
          justify-content: center;

          padding: 0 5px;

          border-radius: 20px;

          background: var(--danger);
          color: var(--text-inverse);

          font-size: 10px;
          font-weight: 800;
        }

        /* =========================================
           ACCOUNT AREA
        ========================================= */

        .md-admin-account-area {
          display: flex;
          align-items: center;
          gap: 10px;

          padding-left: 15px;
        }

        .md-admin-theme {
          display: flex;
          align-items: center;
        }

        .md-admin-account-divider {
          width: 1px;
          height: 30px;

          background: var(--border);
        }

        .md-admin-profile {
          display: flex;
          align-items: center;
          gap: 9px;

          padding: 4px 7px;

          border-radius: 9px;

          color: inherit;
          text-decoration: none;

          transition: background 0.18s ease;
        }

        .md-admin-profile:hover,
        .md-admin-profile.active {
          background: var(--primary-light);
        }

        .md-admin-avatar {
          width: 34px;
          height: 34px;
          min-width: 34px;

          display: flex;
          align-items: center;
          justify-content: center;

          border-radius: 50%;

          background: var(--primary-light);
          color: var(--primary);

          font-size: 16px;
        }

        .md-admin-profile-details {
          display: flex;
          flex-direction: column;
          line-height: 1.3;
        }

        .md-admin-initials {
          font-size: 12px;
          font-weight: 800;
          letter-spacing: 0.3px;
        }

        .md-admin-profile-name {
          max-width: 160px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          color: var(--text-primary);

          font-size: 11.5px;
          font-weight: 750;
        }

        .md-admin-profile-role {
          margin-top: 3px;

          color: var(--text-muted);

          font-size: 10px;
          text-transform: capitalize;
        }

        /* =========================================
           SETTINGS
        ========================================= */

        .md-admin-icon-button {
          width: 36px;
          height: 36px;

          display: inline-flex;
          align-items: center;
          justify-content: center;

          border: 1px solid var(--border);
          border-radius: 9px;

          background: var(--surface);

          color: var(--text-secondary, var(--text-muted));

          text-decoration: none;
          font-size: 15px;

          transition: all 0.18s ease;
        }

        .md-admin-icon-button:hover,
        .md-admin-icon-button.active {
          border-color: var(--primary);
          background: var(--primary-light);
          color: var(--primary);
        }

        /* =========================================
           LOGOUT
        ========================================= */

        .md-admin-logout {
          min-height: 36px;

          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 7px;

          padding: 0 11px;

          border: 1px solid var(--border);
          border-radius: 9px;

          background: var(--surface);

          color: var(--text-secondary, var(--text-muted));

          font-size: 11.5px;
          font-weight: 650;

          transition: all 0.18s ease;
        }

        .md-admin-logout:hover {
          border-color: var(--danger);
          background: var(--danger-bg);
          color: var(--danger);
        }

        /* =========================================
           RESPONSIVE NAVIGATION
        ========================================= */

        /* Laptop widths: the full menu plus the account area is wider than the
           screen, so drop the icons and tighten the spacing. */
        @media (min-width: 1200px) and (max-width: 1499px) {
          .md-admin-nav-list {
            gap: 0;
          }

          .md-admin-nav-link {
            padding: 9px 7px !important;
            gap: 5px;
          }

          .md-admin-nav-link > i:first-child {
            display: none;
          }

          .md-admin-account-area {
            padding-left: 6px;
            gap: 6px;
          }
        }

        /* Phones and tablets: a top bar with a Menu button, and the menu slides in
           from the left as a drawer over a dimmed page. */
        @media (max-width: 1199.98px) {

          .md-admin-navbar {
            min-height: 60px;
            padding: 8px 0;
            padding-top: calc(8px + env(safe-area-inset-top));
          }

          .md-admin-brand {
            min-width: 0;
            margin-right: 8px;
          }

          .md-admin-brand-text {
            min-width: 0;
          }

          .md-admin-brand-name {
            display: block;
            max-width: 46vw;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }

          .md-admin-backdrop {
            display: block;
            position: fixed;
            inset: 0;
            z-index: 1040;
            background: var(--overlay);
            opacity: 0;
            pointer-events: none;
            transition: opacity 0.22s ease;
          }

          .md-admin-backdrop.show {
            opacity: 1;
            pointer-events: auto;
          }

          .md-admin-collapse {
            position: fixed;
            top: 0;
            bottom: 0;
            left: 0;
            z-index: 1050;

            display: flex !important;
            flex-direction: column;

            width: min(88vw, 360px);
            margin: 0;
            padding: 0 16px calc(20px + env(safe-area-inset-bottom));

            overflow-y: auto;
            overscroll-behavior: contain;
            -webkit-overflow-scrolling: touch;

            background: var(--surface);
            border-right: 1px solid var(--border);
            box-shadow: var(--shadow-lg, var(--shadow-sm));

            transform: translateX(-104%);
            visibility: hidden;
            transition:
              transform 0.28s cubic-bezier(0.22, 0.8, 0.24, 1),
              visibility 0s linear 0.28s;
          }

          .md-admin-collapse.show {
            transform: none;
            visibility: visible;
            transition-delay: 0s;
          }

          .md-admin-drawer-head {
            position: sticky;
            top: 0;
            z-index: 1;

            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;

            margin: 0 -16px;
            padding: calc(12px + env(safe-area-inset-top)) 16px 12px;

            background: var(--surface);
            border-bottom: 1px solid var(--border);
          }

          .md-admin-drawer-title {
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            font-size: 15px;
            font-weight: 750;
            color: var(--text-primary);
          }

          .md-admin-drawer-close {
            display: inline-grid;
            place-items: center;
            flex: none;

            width: 44px;
            height: 44px;

            border: 0;
            border-radius: 12px;

            background: var(--surface-secondary, var(--surface));
            color: var(--text-primary);
            font-size: 18px;
          }

          .md-admin-nav-list {
            align-items: stretch;
            gap: 4px;
            padding-top: 14px;
          }

          .md-admin-nav-link {
            width: 100%;
            min-height: 48px;
            justify-content: flex-start;
            padding: 12px 14px !important;
            font-size: 15px;
            border-radius: 12px;
          }

          .md-admin-nav-dropdown > .md-admin-dropdown {
            position: static;
            float: none;
            width: 100%;
            transform: none;
            animation: none;
          }

          .md-admin-dropdown {
            margin: 4px 0 6px 12px !important;
            padding: 4px;

            border: 0;
            border-left: 2px solid var(--border);
            border-radius: 0;
            box-shadow: none;
            background: transparent;
          }

          .md-admin-dropdown .dropdown-item,
          .md-admin-dropdown a {
            min-height: 46px;
            display: flex;
            align-items: center;
            border-radius: 10px;
            font-size: 14.5px;
          }

          .md-admin-account-area {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 12px;

            margin-top: 14px;
            padding: 16px 0 4px;

            border-top: 1px solid var(--border);
          }

          .md-admin-account-divider {
            display: none;
          }
        }

        @media (min-width: 1200px) {
          .md-admin-drawer-head,
          .md-admin-backdrop {
            display: none !important;
          }
        }

        @media (max-width: 575px) {

          .md-admin-toggler-text {
            display: none;
          }

          .md-admin-toggler {
            padding: 8px 12px;
          }

          .md-admin-brand {
            margin-right: 8px;
          }

          .md-admin-brand-name {
            font-size: 13px;
          }

          .md-admin-brand-icon {
            width: 36px;
            height: 36px;
          }

          .md-admin-account-area {
            align-items: stretch;
            flex-direction: column;
          }

          .md-admin-theme {
            padding: 5px 0;
          }

          .md-admin-profile {
            padding: 7px;
          }

          .md-admin-icon-button,
          .md-admin-logout {
            width: 100%;
          }
        }

        /* =========================================
           ACCESSIBILITY
        ========================================= */

        .md-admin-navbar a:focus-visible,
        .md-admin-navbar button:focus-visible {
          outline: 2px solid var(--primary);
          outline-offset: 3px;
        }

        @media (prefers-reduced-motion: reduce) {
          .md-admin-navbar *,
          .md-admin-dropdown {
            animation: none !important;
            transition: none !important;
          }
        }

      `}</style>
    </>
  );
}

export default AdminNavbar;
