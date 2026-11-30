# MyDuka UI, theme and feature audit

Audited: 30 Nov 2026, repo at commit `0b629ae` (`main`).
Method: read of `src/App.jsx`, every navigation component, the theme files, a per-file count of colour and token use, and a scripted comparison of every frontend API call with every backend route (`scripts/check_api_contract.py`, re-runnable).

**Not done:** nothing was viewed in a browser (no `node_modules` or network in the audit sandbox), so visual findings below are read from code and marked *likely* where they depend on rendering. Frontend build and ESLint were not run here (CI runs the build only; ESLint is not in CI).

**Uncommitted changes:** none existed. The repo was a fresh clone with a clean tree and no local branches other than `main`. The only edits from this audit are the new docs, `scripts/check_api_contract.py`, and a 6-line fix in `src/App.jsx` (see 1.1).

---

## 1. UI and theme consistency

### 1.1 The extra "Sign in" button on the MyDuka home page (fixed in this commit)
- `/` rendered **two navbars**: the shop `Navbar.jsx` (topbar "Welcome to MyDuka · A better way to shop", Wishlist, Track Order, Help & Support, Cart, **Sign in**) stacked above the home page's own header (Features, How it works, Log in, Get started).
- That shop **Sign in** goes to `/login`, the legacy customer login, which posts to `/customers/login`. That route no longer exists on the backend (the legacy auth modules were deleted on 29 Nov). It cannot work.
- Fix applied: `App.jsx` no longer shows the shop navbar on `/`.
- **Still the same problem on:** `/about`, `/terms`, `/privacy` (they have no header of their own, so they show the shop navbar and a shop topbar on platform pages), and on `/login`, `/register`, `/forgot-password`, `/reset-password`. Needs a proper platform header (plan, phase 1).

### 1.2 One token system exists, but most pages bypass it
`src/styles/theme.css` is a good design system: light and dark tokens (111 custom properties), shared `.md-btn`, `.md-card`, `.md-table`, `.md-badge`, `.md-input` classes. In practice:

| Measure | Result |
|---|---|
| Hard-coded hex colours in `src/` | **2,143** (against 1,952 `var(--…)` uses) |
| `App.css` alone | 298 hex, 55 `rgba()`, plus a large unused legacy `hm-*` block |
| Files with more than 20 hex values and no dark-mode handling | **40** (every seller page, all legacy customer pages, shop navbar, Home, Storefront, SuperAdminShell, CashierPOS, Checkout) |
| Pages that use no tokens at all | Login, Register, ForgotPassword, ResetPassword, MyMessages, CashierDeliveries, CashierOrders |
| Per-page `<style>` blocks with their own namespace (`md-orders-`, `md-pos-`, `mp-`, `inv-` …) | essentially every page; they re-implement buttons, cards, tables and badges that `theme.css` already provides |

### 1.3 Consequences (*likely*, to confirm in a browser)
- **Dark mode is half-applied.** `ThemeContext` defaults to `system` and sets `data-theme` on the whole app, and `body` uses `var(--background)`. Pages that hard-code `#fff` therefore render white cards on a dark page for anyone whose device is in dark mode. The theme switcher only appears in the admin navbar, cashier navbar, and the admin/business/super-admin login pages. It does **not** appear on the home page, shop navbar or storefront, so a customer cannot change it, but still gets it applied.
- **Two purples.** Home defines `--md-primary: #635bdb`; `theme.css` is `#635bff`. The shop navbar hover is `#5148ed` (theme: `#5148e5`), with extra one-off tints (`#c8c3ff`, `#f4f3ff`, `#f8f8ff`).
- **Two typefaces.** Inter is the intended face, but `App.css` (13 places) and `ProductDetails.jsx` still use Georgia serif.
- **Status colours are ad hoc** (for example the navbar badge `#ef476f` and many one-off reds/greens) instead of `--danger`, `--success`, `--warning`.
- **Bootstrap green spinners** (`text-success`) in the protected-route loaders on an indigo brand.
- **Four different sign-in designs**: customer Login/Register/Forgot/Reset (no tokens), AdminLogin, CashierLogin, SuperAdminLogin (tokens, theme switcher).
- **SuperAdminShell** has 36 hard-coded hex values and no dark handling, yet its Settings page offers a Light/Dark switch. Dark mode there is probably partly broken.
- `STATUS.md` says the indigo brand is centralised "about 100 values" at the 30 Nov pass; this audit finds the long tail is much larger (above).

### 1.4 What is already consistent
Brand colour is indigo everywhere; admin, cashier and super-admin areas each have a single shell/navbar; super-admin pages share `SuperAdminShell`; legal pages (`LegalPage.jsx`) use tokens with fallbacks.

---

## 2. "Frontend preview mode" and pages that are not connected

### 2.1 The preview-mode switch
- `App.jsx`: `FRONTEND_DEMO_MODE = import.meta.env.DEV || VITE_FRONTEND_DEMO_MODE === "true"`. When true, the **admin, cashier and super-admin route gates are removed** (no login needed).
- `AdminDashboard.jsx` has the same flag (`PREVIEW_MODE`) and, when on, shows invented data ("MyDuka Demo Store", two branches, two staff).
- **Production is safe today:** the Vercel `myduka` project has only `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_API_URL` set in production. The flag is on only under `npm run dev`. That is why local runs look "in preview mode" while the deployed app does not.
- Risk: `DEV` makes preview the **default** for every developer run. It should be opt-in only, or removed (plan, phase 4).

### 2.2 Business admin pages (sidebar) — real vs preview-only
Preview-only means: no backend call, state held in memory, a "Frontend preview" banner, data lost on refresh. **These are live in production.**

| Admin page | State | Backend that already exists |
|---|---|---|
| Dashboard | **Partial**: loads business, branches and staff only (counts); no sales, orders or stock KPIs | `GET /reports/overview` |
| Products, Categories | Real | yes |
| Stock Management (Inventory) | Real; "± Stock adjustments coming soon" | `stock_movements` table has adjustment/damage/correction types; no route |
| Stock Transfers, Branches | Real | yes |
| Website Orders | Real (confirm, progress, cancel, record payment) | yes |
| Reports & Analytics | Real | yes |
| Customers | Real | yes |
| Cashiers (staff, invitations) | Real | yes |
| Settings (+ Online shop) | Real | yes |
| **Website Sales** (`seller/Sales.jsx`) | **Preview-only, always empty** | online orders confirmed or later, via `GET /orders` |
| **POS Sales** (`seller/POSSales.jsx`) | **Preview-only, always empty** | `GET /pos/sales`, `/pos/sales/:id`, `POST …/void` already exist |
| **Stock History** (`seller/StockHistory.jsx`) | **Preview-only** | `stock_movements` table is written by the SQL functions; no read route |
| **Deliveries** (`seller/Deliveries.jsx`) | **Preview-only** ("temporary delivery task") | delivery data lives on `online_orders` (fulfilment type, address, `delivered_at`) |
| **Payments** (`seller/Payments.jsx`) | **Preview-only** | `online_order_payments`, `pos_sale_payments` tables; no list route |
| **Messages** (`seller/Messages.jsx`) | **Preview-only** | **no messages table exists** (the `message.py` model is stale) |
| **Subscription & Billing** (`seller/Subscription.jsx`) | **Preview-only** | `subscriptions` table exists (super admin reads it); no owner route |
| **Business profile** (`/admin/profile`) | **Preview-only** ("Profile preview updated. Changes have not been saved") | `GET/PATCH /api/profile/me` already exist |
| `AdminOrderDetails.jsx` | Broken: calls `/admin/orders` (does not exist); the route `/admin/orders/:id` is reachable | list page already has a detail modal |

Several real pages still name CSS classes `*-preview` (`md-orders-preview`, `md-preview-banner`, `inv-preview`, `mr-preview`): these are error/notice banners, not preview mode. Rename for clarity.

### 2.3 Cashier workspace
- Nav: POS, Sales History, Stock — real.
- **Orphan routes with no backend** (not in the nav, but reachable by URL): `/cashier/orders`, `/cashier/deliveries`, `/cashier/stock-history` (all call `/cashier/...` endpoints that do not exist).
- `CashierPOS` still contains M-Pesa code calling `/payments/cashier-stk-push` and `/cashier/sales/:id/payment-status` (neither exists). The option is disabled in the UI ("coming soon"); portion sales are also disabled.

### 2.4 Public and customer-facing legacy pages
The platform moved to per-shop storefronts (`/s/<slug>`, accounts at `/s/<slug>/account`). The pre-multi-tenant pages are still routed and call routes that were deleted:

| Route(s) | Problem |
|---|---|
| `/login`, `/register`, `/forgot-password`, `/reset-password` | call `/customers/*` — no route; replaced by `/s/<slug>/account` |
| `/account`, `/account/orders`, `/account/orders/:id`, `/account/profile` | read the legacy `customerToken`; no backend |
| `/products`, `/products/:id` | call `/products` and `/products/:id` — no route (replaced by `/s/<slug>` and `/s/<slug>/products/:id`) |
| `/ask-support` | calls `/messages`, `/customers` — no route |
| Shop navbar notifications bell and "Help & Support" badge | poll `/notifications/customer/:id` and `/messages/unread-count` every 15 s — no routes (silent 404s) |
| `/track-order` | static page, no API |
| `/wishlist` | works (browser storage only) |
| `/cart`, `/checkout`, `/order-confirmation` | work for the active shop; `Checkout` still contains an unreachable M-Pesa call |
| `/backend-test` | developer page is publicly routable in production |

Not routed and unused (dead code): `pages/seller/Dashboard.jsx`, `pages/MyMessages.jsx`, `components/AdminRouteGate.jsx` (legacy `adminToken`), `components/ProductCard.jsx`, `components/Footer.jsx`, `STORE_PHONE`/`STORE_LOCATION`/`STORE_TAGLINE` in `config/store.js` (placeholder `07XXXXXXXX`), the `hm-*` block in `App.css`, stale ORM models (`message`, `notification`, `payment`, `cashier*`, …).

### 2.5 Super Admin
Overview, Businesses, Business details, Users, Subscriptions, Analytics, Audit logs, Settings and Profile are on real data. Plans, Support and Notifications are honest "Not available yet" pages. **Nothing here has been seen in a browser or against a real platform-admin login:** the live project has no `platform_admins` row (only the owner can add one; command in `STATUS.md`).

---

## 3. Contract check result (scripted)

`python3 scripts/check_api_contract.py` — 100 backend routes, 117 frontend calls, **32 calls with no backend route**, all in the legacy and cashier files listed above:

```
AdminNavbar            GET /admin/messages/unread-count
Navbar (shop)          5 notification/message calls
AdminOrderDetails      GET /admin/orders
AskSupport             3 calls (/messages, /customers)
Checkout               /payments/status, /payments/stk-push   (M-Pesa, deferred)
ForgotPassword, Login, Register, ResetPassword   /customers/*
MyMessages             3 calls (/messages)
Products, ProductDetails   /products, /products/:id
CashierDeliveries (3), CashierOrders (2), CashierStockHistory (1)
CashierPOS             payment-status, cashier-stk-push   (M-Pesa, deferred)
```

Every call from the real pages (products, categories, inventory, transfers, branches, orders, reports, customers, staff, settings, online shop, POS, storefront, super admin) matches a backend route.

## 4. Quality gaps that affect "done"
- **No frontend tests** of any kind; ESLint is not in CI. Backend has 169 test functions (fake-database tests plus SQL assertions in the CI database job).
- Backend routes for the real pages were verified in CI and by live SQL smoke scripts, but the **browser screens were never walked through** (`STATUS.md` smoke tests 1 to 6 are still owed).
- Terms and Privacy are a draft and need a lawyer.
- There is no platform contact page or address.
- Role-based hiding is done only in `AdminNavbar`; pages themselves rely on the backend returning 403, so a cashier-role user who types `/admin/...` sees a page that errors instead of a clear "not allowed".
