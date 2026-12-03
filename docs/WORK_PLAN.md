# MyDuka work plan: UI consistency, feature completion, testing

Companion to `docs/UI_AND_FEATURE_AUDIT.md` (findings). Sizes: **S** under half a day, **M** about a day, **L** several days. Work module by module, each phase merged to `main` as its own small batch (the free Vercel plan allows 100 deployments a day, and every push builds both projects, so batch pushes).

Decisions the owner should confirm before the phase that needs them are marked **DECIDE**.

---

## Phase 0: Baseline (S) — do first
Nothing else can be judged without seeing the app.
- [ ] 0.1 In an environment with network: `npm ci`, `npm run lint`, `npm run build`. Record the ESLint error count as the baseline.
- [ ] 0.2 Add a Playwright script (`scripts/screenshots.mjs`) that visits every route in the matrix **{light, dark} × {390 px, 1280 px}** and saves PNGs. Run it now and keep the output as "before". Authenticated areas use a seeded test business and a test platform admin.
- [ ] 0.3 Add `npm run lint` and `python3 scripts/check_api_contract.py` to `.github/workflows/ci.yml` (contract check non-blocking until Phase 5 clears it, then `--strict`).
- [ ] 0.4 Run the six owed smoke tests in `STATUS.md` on a test business and write the pass/fail results into `STATUS.md`. Fix anything they find before building more.

## Phase 1: Navigation and identity (M)
Goal: every area has exactly one header, and no platform page shows shop UI.
- [x] 1.0 Home no longer stacks the shop navbar (done in this commit).
- [x] 1.1 New `PlatformHeader` and `PlatformFooter` components (tokens only, with theme switcher). Header: logo, Features, How it works, **Log in** (→ `/admin-login`), **Get started** (→ `/business-register`). Use on `/`, `/about`, `/terms`, `/privacy`, and replace Home's own inline nav and footer with them.
- [x] 1.2 The shop navbar appears **only** under `/s/:slug/*`, `/cart`, `/checkout`, `/order-confirmation`, `/wishlist`, `/track-order`. Its **Sign in** goes to `/s/<slug>/account`, never `/login`.
- [x] 1.3 Remove the shop navbar's bell and "Help & Support" badge polling (no backend). Re-add when Phase 5 F8/F9 ships.
- [x] 1.4 Redirect legacy routes: `/login`, `/register`, `/forgot-password`, `/reset-password` → `/s/<lastShop>/account` if a shop is known, else `/`. `/account/*` the same. `/products`, `/products/:id` → the shop. Delete the legacy pages in Phase 6.
- [x] 1.5 Unlist `/backend-test` from production routes (keep behind `import.meta.env.DEV`).
- [x] 1.6 Show the theme switcher on the shop navbar and platform header (customers currently get the theme applied but cannot change it).
- **Acceptance:** each route in the matrix has one header; no link anywhere targets a removed route; `check_api_contract.py` reports nothing from `Navbar.jsx`.

## Phase 2: Theme foundation (M)
- [x] 2.1 Extend `theme.css` with what pages are missing: `--on-primary` (text on brand), `--overlay`, `--radius-sm/md/lg`, `--space-*`, `--font-heading`/`--font-body` (Inter only), chart/status palette.
- [ ] 2.2 Move the shared primitives out of per-page `<style>` blocks into `theme.css` or one `components.css`: button (primary, secondary, danger, ghost), card, table, badge, input/select/textarea, modal, page header, empty state, notice banner (`info`, `success`, `warning`, `danger`), loading spinner (indigo, not Bootstrap green).
- [x] 2.3 Add `scripts/check_theme.py` (or an ESLint/stylelint rule): **fail CI on any new hex or `rgb()` literal outside `theme.css`**, with an allow-list file listing current offenders so the number can only go down.
- [x] 2.4 Delete the unused `hm-*` block and the `--md-*` compatibility layer once pages stop using it.
- **Acceptance:** the checker runs in CI; primitives documented in a short `docs/DESIGN_SYSTEM.md` (token table and one example per component).

## Phase 3: Page migration to tokens (L, in this order)
For each file: replace hex/rgba with tokens, swap local button/card/table styles for the shared ones, remove Georgia, then check light and dark at 390 and 1280 px. Tick the file off in the allow-list from 2.3.

1. [x] 3.1 **Public:** Home (also align `#635bdb` to `--primary`; background and text to tokens; make the dashboard preview card theme-aware), About/Terms/Privacy.
2. [~] 3.2 **Sign-in and registration, unified layout** (done: `AuthLayout` with SuperAdminLogin, CashierLogin, AcceptInvitation; open: AdminLogin split panel and BusinessRegister wide form, which need a visual check before moving) (one `AuthLayout` component): AdminLogin, BusinessRegister, CashierLogin, SuperAdminLogin, AcceptInvitation. Delete legacy customer Login/Register/Forgot/Reset in Phase 6.
3. [x] 3.3 **Storefront (what customers see):** StorefrontHome, StorefrontProductDetails, StorefrontAccount, Cart, Checkout, OrderConfirmation, TrackOrder, Wishlist, shop Navbar, ProductDetails serif removal. Highest customer-visible value.
4. [x] 3.4 **Business admin:** AdminNavbar, AdminDashboard, then seller pages by size of the problem: Products (93 hex), Categories, Orders, Sales, POSSales, Messages, Customers, Deliveries, Payments, Profile, Settings, Subscription, Reports, Cashiers, Branches (known hard-coded colours), Inventory, StockHistory, StockTransfers.
5. [x] 3.5 **Cashier:** CashierPOS, CashierNavbar, SalesHistory, CashierStock (the orphan Orders/Deliveries/StockHistory are deleted in Phase 6, not migrated).
6. [x] 3.6 **Super Admin:** SuperAdminShell (dark mode check first, because its Settings page offers it), then the pages.
- **Acceptance:** `check_theme` allow-list is empty; every route passes the screenshot matrix with no white-on-dark or dark-on-dark text; WCAG AA contrast on body text and buttons in both themes.

## Phase 4: Remove preview mode (S)
- [x] 4.1 Delete `FRONTEND_DEMO_MODE` and the three route-gate wrappers in `App.jsx`; use the real protected routes always.
- [x] 4.2 Delete the `PREVIEW_MODE` block and demo data from `AdminDashboard.jsx`.
- [ ] 4.3 For local UI work without a backend, document one opt-in path (`VITE_UI_FIXTURES=true`, off by default, never on in Vercel) **or** point developers at a test Supabase project. **DECIDE** which.
- [x] 4.4 Rename `*-preview` CSS classes that are really notice banners.
- **Acceptance:** `grep -ri "preview mode\|demo" src` returns nothing user-visible; `npm run dev` requires sign-in like production.

## Phase 5: Finish the unfinished features (roadmap)
Ordered by value and effort. Each item = backend route (+ tests) → page wired to it → banner removed → smoke test. Everything that already has a backend route comes first.

| # | Feature | Today | Work | Size |
|---|---|---|---|---|
| F1 | **Business profile** (`/admin/profile`) | **done, not browser-tested** | wire to `GET/PATCH /api/profile/me` and business `PUT`; avatar upload to Supabase Storage | S |
| F2 | **POS Sales** (admin) | **done, not browser-tested** | wire to `GET /pos/sales`, detail, and void (permissions already enforced) | S–M |
| F3 | **Website Sales** | **done, not browser-tested** | list online orders confirmed or later from the orders endpoint; totals, date filter, CSV export (UI exists) | S |
| F4 | **Dashboard KPIs** | **done, not browser-tested** | today's sales (POS + online), pending online orders, low stock, top products, from `/reports/overview`; branch selector already exists | M |
| F5 | **Stock History** | **done, not browser-tested** | new `GET /inventory/movements` over `stock_movements` (filters: product, branch, type, date) + tests; wire page | M |
| F6 | **Payments** | **done, not browser-tested** | new list route over `online_order_payments` and `pos_sale_payments`; methods screen becomes read-only until M-Pesa; remove "preview" actions | M |
| F7 | **Subscription & Billing** | **read-only done**; billing later | read-only `GET /businesses/:id/subscription` (plan, status, trial end) from `subscriptions`; billing/checkout later. **DECIDE** pricing and plan limits | S read-only, L billing |
| F8 | **Deliveries** | **done (MVP), not browser-tested** | MVP: a view of delivery-type online orders with status actions through the existing status endpoint (no new tables). Driver assignment needs columns on `online_orders` (**DECIDE** if wanted) | M |
| F9 | **Stock adjustments** (Inventory "coming soon") | **done** (PR #22, migration 0012 applied) | Postgres function writing `adjustment`/`damage`/`correction` movements against a batch, route, modal; reuses F5 for the audit trail | M |
| F10 | **Messages / customer support** | preview (no table) | **DECIDE:** build (new `messages` table, storefront contact form, owner inbox, unread badge) **or** replace with the shop's contact phone and email on the storefront and hide the admin item. Recommended: hide now, build after email/SMS provider is chosen | L / S |
| F11 | **Customer notifications** (shop bell) | removed in 1.3 | `notifications` table exists; needs the email/SMS provider decision | M |
| F12 | **Role-aware pages** | only nav hides items | shared `RequirePermission` wrapper showing "You do not have access to this page" (instead of a failed request) | S |
| F13 | **Cashier online orders / deliveries / stock history** | orphan routes | delete the three routes (Phase 6); later add "Online orders" for cashiers by reusing `/businesses/:id/orders` if cashier permission is granted | S / M |
| F14 | **Platform contact page**, lawyer review of Terms/Privacy | missing | needs a contact address and a reviewer (owner action) | S |
| F15 | **Super Admin Plans, Support, Notifications** | "Not available yet" | need tables and design | L |
| F16 | **Deferred by the owner** | M-Pesa STK push and callback, email and SMS provider, portion sales, refunds (`pos_refunds` table exists), customer phone/email verification, per-IP throttling | not started | L each |

Owner-only steps: add the first `platform_admins` row; set `CUSTOMER_AUTH_SECRET`, `MAIL_*`, `FRONTEND_URL` on the backend; delete the `pending/next-batch` branch.

## Phase 6: Clean-up (S)
- [x] Delete dead code listed in the audit (2.4): `seller/Dashboard.jsx`, `MyMessages.jsx`, `AdminRouteGate.jsx`, `ProductCard.jsx`, `Footer.jsx`, `AdminOrderDetails.jsx` and its route, legacy customer pages and `/account/*`, cashier orphan pages and routes, M-Pesa calls that reach missing routes (keep the disabled option with a clear "coming soon" until F16), unused `config/store.js` values.
- [x] Remove stale ORM models for tables the app no longer uses (13 unused model files removed; all queries use SQL; the tables stay in the database).
- [x] Switch `check_api_contract.py` to `--strict` in CI.
- **Acceptance:** contract check reports **0** unmatched calls.

## Phase 7: Testing (last, but gated: nothing is "done" until this passes)

**7.1 Automated, in CI on every push**
- `npm run lint` and `npm run build`: zero errors.
- `python3 scripts/check_api_contract.py --strict`: zero unmatched calls.
- `scripts/check_theme.py`: zero new hard-coded colours.
- Backend `pytest`: existing 169 plus tests for each new route (F1 to F9): permission denied for the wrong role, tenant isolation (another business's id returns 404/403), validation errors, happy path.
- SQL database job: add assertions for new functions (F9 adjustments restore and deduct from the right batch; concurrency unchanged).

**7.2 Frontend component tests** (add Vitest + React Testing Library)
- `App` header logic: exactly one header on each route class (platform, shop, admin, cashier, super admin, auth).
- Route gates: unauthenticated visit to `/admin`, `/cashier/pos`, `/superadmin/dashboard` redirects to the right login. **No bypass in any mode.**
- Shop navbar: Sign in links to `/s/<slug>/account`; cart count; no network calls to removed endpoints.
- Each newly wired page: loading, empty, error, and populated states against a mocked API.
- `ThemeContext`: light, dark, system; persisted; applied before first paint (no flash).

**7.3 Visual and accessibility**
- Re-run the Phase 0 screenshot matrix and compare with "before": no horizontal scroll at 390 px; no unreadable text in dark; consistent header, spacing, and button styles across areas.
- axe-core accessibility scan on every route: no contrast violations (AA), form labels, focus states, keyboard navigation through the navbar and modals.

**7.4 Manual smoke test per role** (on a test business, after migrations are applied)
1. **Visitor:** home → Features → Get started → register a business (Phase 3.2 layout) → confirm email/redirect flow.
2. **Owner:** sign in; dashboard KPIs match known sales; create category and product; receive stock; transfer between branches; adjust stock (F9) and see it in Stock History (F5); invite a cashier and a manager; edit business profile (F1); publish the online shop.
3. **Cashier:** accept invitation; POS cash sale; sales history; stock page; void as owner and confirm stock returns to the same batch; owner sees it in POS Sales (F2).
4. **Customer:** open `/s/<slug>`; add to cart; guest checkout; create an account; saved address; second order signed in; order history; password reset (needs mail configured).
5. **Owner, orders:** confirm, progress, deliver, record payment; cancel one before and one after confirming and verify stock; Website Sales (F3), Deliveries (F8) and Payments (F6) show the same orders and amounts.
6. **Super admin:** sign in as the platform admin; overview, businesses, suspend and reactivate a business (its shop closes and reopens), users, subscriptions, audit log shows the suspension.
7. **Themes:** repeat 1 to 6 in light and dark and on a phone.

**7.5 Release gate**
- Push to `main` in one batch; confirm both Vercel deployments are `READY` and that `get_runtime_errors` for `myduka` and `myduka-backend` shows nothing new for the first hour.
- Update `STATUS.md`: what was verified in a browser (and by whom), what was not.

---

## Suggested order and checkpoints
`0 → 1 → 2 → 3.1–3.3 (visitor and customer see the polish first) → 4 → 5 F1–F4 → 3.4–3.6 → 5 F5–F9 → 6 → 7`.
Checkpoints for the owner: after Phase 1 (navigation), after 3.3 (storefront), after Phase 5 F4 (dashboard), and at Phase 7.4.

## Progress log

- 2026-12-01: Phase 1 and 4 done; F1 to F7 (read-only) wired. New backend routes: `/inventory/movements`, `/payments`, `/subscription` (PR #18, CI green). Not verified: nothing viewed in a browser; ESLint and `npm run build` ran only in CI. Remaining: F8 deliveries, Phase 2/3 theme migration, CI lint and `--strict`, Phase 7 tests.
- 2026-12-01: F8 Deliveries now lists delivery-type online orders and advances them (ready, dispatch, delivered) through the existing order status endpoint. Driver assignment still needs a DECIDE.
- 2026-12-01: Theme codemod (`scripts/migrate_theme_colors.py`) moved about 1,200 hard-coded colours to tokens across 42 files; `scripts/check_theme.py` plus `theme_allowlist.json` now fail CI when colours grow (173 left in 35 files, mostly storefront cart/checkout, super admin login, status colours without a token). App.css pruned from 1,100 lines of unused legacy rules to the live ones. Not verified visually in light or dark.
- 2026-12-01 (later): colour migration finished apart from white-alpha overlays on brand surfaces and per-shop brand colours set inline; `theme_allowlist.json` is down to 0 to 1 entries. Added `--shadow-color` token. 3.2 (unified AuthLayout component) still open: auth pages use tokens now but keep their own layouts. Needs a visual check in light and dark, which is the Phase 7 screenshot job.
- 2026-12-01 (later): Phase 7.2 started. Vitest + Testing Library added and run in CI (8 tests: platform header links, admin route gate with no bypass, shop navbar sign-in link and cart count; all pass in CI). Still to write: other route gates, wired pages (loading, empty, error, populated), ThemeContext, ESLint step and `--strict` contract check in CI, Playwright screenshots, axe scan.

## Super Admin completion

- [x] Plans, editable Subscriptions, platform Settings, plan limits (PR #27, migration 0013)
- [x] Notifications from live data (PR #28)
- [x] Support inbox and business Help & Support (PR #29, migration 0014)
