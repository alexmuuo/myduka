# MyDuka project status

Last updated: 29 Nov 2026. Everything below is merged to `main` unless it says otherwise.

## Built
| Area | State |
|---|---|
| Auth, business registration, roles and permissions (owner / manager / cashier) | Merged |
| Business profile, branches, staff and invitations | Merged |
| Products and categories (business-scoped) | Merged |
| Batch inventory: receipts, batches, FEFO/FIFO allocation, immediate transfers | Merged |
| Cashier sign-in (Supabase) and POS: cash sales, sales history, void with batch restore | Merged (PR #9) |
| Customers (business-scoped CRUD) | Merged (PR #9) |
| Online orders: list and detail, read-only | Merged (PR #9) |
| Reports: batch-costed POS profit, online order totals, inventory valuation | Merged (PR #9) |
| Storefront catalogue: public shop API, owner "Online shop" settings, `/s/<slug>` | Merged (PR #10) |
| Guest checkout: atomic order placement with stock reservation, pay on delivery or pickup | Merged (PR #11) |
| Owner order fulfilment: confirm, progress, cancel, record payment, with batch-safe stock handling | Merged (PR #12) |
| In-app new-order alert: count of pending online orders on the admin navigation (refreshes every 30 s) | Merged |
| New-order email alerts to the shop | Merged (PR #15) |
| Customer accounts per shop (step B2): sign up and sign in at `/s/<slug>/account`, saved addresses, order history, checkout linked to the account | In the customer-accounts PR |

## Migrations (run in order in the Supabase SQL editor, after a backup; all are additive and idempotent)
`0001` baseline (existing project: do not run, stamp it), `0002_batch_inventory`, `0003_business_foundation`, `0004_customer_profile_fields`, `0005_storefront_foundation`, `0006_place_online_order`, `0007_online_order_fulfilment`, `0008_customer_accounts`, `0009_harden_report_views`, `0010_reset_throttle`, `0011_customer_accounts_switch`, `0012_stock_adjustments`, `0013_platform_plans_settings`, `0014_support_tickets` (all applied to the live project). Files are in `backend/migrations/sql/`.

## Verified vs not
- GitHub Actions runs on every push and pull request: the backend tests, the production frontend build, and a **database job** that applies migrations 0001 to 0008 (each twice) to an empty PostgreSQL 16, then runs assertion tests for order placement and for confirm, progress, cancel and payment (stock deduction, same-batch restore, rollback on shortage, tenant isolation, privileges), the real storefront catalogue query, and a 10-way concurrency race for the last unit of stock. All pass.
- That job uses small stand-ins for Supabase's `auth` schema and roles, so it proves the SQL and stock logic, not Supabase-specific behaviour (real RLS policies, real auth tokens).
- **Not verified against your live Supabase:** the migrations on your actual project, the POS sale and void, customers, orders and reports queries (they pass fake-database tests only), and the storefront API through Flask with a real connection. Vercel previews were blocked by the account's build rate limit.

## Smoke tests still owed (owner, on a test business)
1. POS: receive stock, cash sale, check history, void, confirm stock is restored to the same batch.
2. Customers: create and edit as owner and manager.
3. Orders: list and detail as owner, manager and cashier.
4. Reports: reconcile totals against known sales and stock.
5. Storefront: publish under Settings, Online shop; open `/s/<address>`; check prices match the next batch; unpublish and confirm it disappears.
6. Online order end to end: place an order as a guest, see the stock held, confirm it on the Orders page (stock drops from the right batch), mark it delivered and paid; then place and cancel another before and after confirming and check stock returns.

## Known limits
- M-Pesa and portion sales are disabled at the POS; online payment is recorded manually by the owner. There is no refund flow, so a paid order cannot be cancelled in the app.
- Pending online orders hold stock until the owner confirms or cancels them. Owners and managers see a count badge on the admin navigation, but there is no email or SMS yet (that needs a provider choice), so someone has to have the admin open.
- An owner who sells at the POS gets a `branch_staff` row created for that branch (the sales table requires one).
- Storefront checkout is pay on delivery or pickup. Customers can order as guests (when the owner allows it) or signed in to their shop account.
- The ten legacy route files and three legacy auth modules (admin, cashier, customer) were deleted on 29 Nov 2026; nothing imported them. Some ORM models for old tables remain and are stale (the database is the source of truth).
- ORM models for some tables are stale compared with the database (the database is the source of truth).

## Next
1. Email or SMS alerts for new orders (needs a provider: for example Africa's Talking for SMS, or Resend/SMTP for email).
2. Customer accounts, next steps: phone or email verification. (The owner switch to turn accounts off is built.) (Password reset by email is built.) (Accounts themselves are built, see below.)
3. M-Pesa STK push and callback; email and notifications.
4. Super Admin analytics; end-to-end tests; production readiness.

## New-order email alerts (29 Nov 2026)
- `backend/order_notifications.py` emails the shop (storefront contact email, else the active owners' account emails) when an online order is placed. Best effort: it runs after the order commits, never fails the order, and does nothing until MAIL_SERVER, MAIL_USERNAME and MAIL_PASSWORD are set on the backend. Unit-tested with fake mailers; no real SMTP delivery has been tested. SMS is not built yet.

## Live Supabase (29 Nov 2026; 0010 applied too)
- Connected to the `myduka` Supabase project (eu-west-1). Migrations 0001 to 0007 were already applied; 0008 (customer accounts) and 0009 (security hardening) were applied on 29 Nov 2026. Verified: `customer_credentials` has RLS on and no privileges for `anon` or `authenticated`.
- 0009 fixes a real leak found by the Supabase advisor: the eight legacy `report_*` views ran as their owner and were readable with the public anon key. They are now security_invoker and closed to `anon`.
- Remaining advisor notes (not fixed, by design): RLS-without-policy tables are backend-only; the `is_business_member`, `has_business_role` and `can_access_branch` helpers stay executable because RLS policies use them; leaked-password protection is a dashboard toggle (Supabase Auth, Password security).

- **Live smoke test passed (29 Nov 2026)** on the real `myduka` Supabase project, via `backend/tests/live/smoke_live.sql` (a rolled-back transaction with its own throw-away business; re-run it after any migration): stock received into batches, an online order priced from the earliest-expiry batch with stock only reserved, confirm deducting from that batch, cancel after confirm restoring the same batch, overselling refused while stock is reserved and released on cancel, a pickup order taken through ready, delivered and paid in cash, and another business refused access to the order. Confirmed afterwards that nothing was left behind. A second script, `backend/tests/live/smoke_live_pos.sql`, also passed live: a POS sale of 7 split 5+2 across two batches with the weighted average cost recorded, the report views running on real data, a void restoring both batches, and a second void not restoring stock twice. This covers the SQL only; the Flask routes, the browser screens and customers are still owed a manual smoke test.

## Deployment note (30 Nov 2026)
- Vercel (free plan) rate-limited deployments for a few hours on 29 Nov 2026 ("retry in 24 hours"); the limit lifted by the morning of 30 Nov and all held commits were pushed to `main` in one push. Production (both projects) is now on the latest `main`, which includes password reset, the customer-accounts switch, the live smoke tests and the Super Admin pages. No runtime errors in the first hour. To avoid the cap again, batch changes into fewer pushes (the free plan allows 100 deployments a day, and every push to `main` makes one per project).
- A branch `pending/next-batch` was used as a backup while pushes were held; it is identical to `main` and can be deleted in GitHub.

## Super Admin analytics (30 Nov 2026)
- The old Super Admin Analytics page showed hard-coded made-up numbers (revenue, growth, categories, activity) and called no API. It is replaced by `src/pages/superadmin/Analytics.jsx`, which reads `GET /api/superadmin/analytics?months=3|6|12` (platform admins only; `backend/superadmin_analytics.py`). Shows: total revenue and sales (POS + online), businesses (and how many sold in the last 30 days), users, branches, shops open, shop customers, pending online orders, revenue by month (stacked bars), new businesses and users by month, top 10 businesses in the last 30 days, online orders by status, and subscriptions by plan.
- Definitions: POS sales are completed sales (voided excluded); online sales are orders confirmed or later (pending and cancelled excluded); revenue is the sum, dated by sale date.
- **Verified:** the exact SQL was run on the live Supabase project in a rolled-back transaction with seeded data (voided sale and pending order excluded, 840 + 240 = 1,080, 3-month window, status and plan counts). **Not verified:** the page in a browser, or the endpoint behind a real platform-admin login (needs a platform_admins row; none exists yet on the live project).
- **Super Admin pages rebuilt on real data (30 Nov 2026):** Platform overview (`src/pages/superadmin/Dashboard.jsx`, from `/api/superadmin/dashboard` and `/analytics`), Analytics, and Businesses (`Businesses.jsx`: search, active/suspended filter, paging, plan, branches, staff, products, 30-day revenue, last sale, shop open, and Suspend / Reactivate with confirmation; each change is written to `business_audit_logs` as `business_suspended` / `business_reactivated`). Suspending blocks the business's sign-in checks, closes its public shop and stops staff invitations; nothing is deleted, and reactivating restores it. The old mock Dashboard and Businesses pages were removed. All share `src/components/superadmin/SuperAdminShell.jsx`.
- **Users, Subscriptions and Audit logs now real (30 Nov 2026):** `src/pages/superadmin/Users.jsx` (accounts with their businesses and roles, platform-admin badge, search by name/email/phone), `Subscriptions.jsx` (plan/status filters, totals, trials ending within 7 days flagged) and `AuditLogs.jsx` (action filter, search, who/what/when and the change). Read-only, backed by `GET /api/superadmin/users|subscriptions|audit-logs` (`backend/superadmin_directory.py`; SQL checked against the live schema). Shared list plumbing is in `src/components/superadmin/directory.jsx`. The old mock pages were removed.
- **Business details now real (30 Nov 2026):** `src/pages/superadmin/BusinessDetails.jsx` at `/superadmin/businesses/:id` (linked from the Businesses list): profile, shop and plan, 30-day and all-time revenue, sales, products, pending online orders, branches, staff, recent audit entries, and Suspend / Reactivate. Backed by `GET /api/superadmin/businesses/<id>` (`backend/superadmin_business_detail.py`). The mock page was removed.
- **Theme consistency pass (30 Nov 2026):** the indigo brand is kept (a green trial was reverted at the owner's request). `src/styles/theme.css` is the single source of colours; about 100 hard-coded indigo/blue values in pages and `App.css` now use its tokens (`--primary`, `--primary-hover`, `--primary-light`, `--primary-rgb`), so a re-skin is one file. `App.css` no longer overrides the `--md-*` tokens with its own indigo. Products page headings use Inter instead of serif. Routes with no page were removed (Contact, cashier Held sales, Shift, Profile, Settings) and now show Not Found. About, Terms and Privacy are real pages (`src/components/LegalPage.jsx`); sign-in and registration now link to them, replacing leftover liquor-store wording ("comply with applicable age requirements"). **The Terms and Privacy text is a plain-language draft and should be reviewed by a lawyer before launch.** There is no Contact page (no platform contact address has been given). Customer storefront pages (cart, checkout, shop) paint their own light surfaces and are unchanged. `App.css` still holds a large block of unused legacy `hm-*` styles (no component uses them); harmless, not removed. Not yet viewed in a browser.
- **Super Admin is now one consistent area:** every page uses `SuperAdminShell`. Profile is real (`/superadmin/me`); Settings offers a Light/Dark/Match-device switch; Plans, Support and Notifications are honest "Not available yet" pages (no tables behind them) instead of screens with invented data. Sidebar: Overview, Businesses, Users, Subscriptions, Plans, Analytics, Support, Notifications, Audit Logs, Settings, My profile.
- **No Super Admin page shows invented data any more.** Plans, Support and Notifications need tables and a design decision before they can be built.
- Seeing any of these pages needs a row in `platform_admins` for your user (none exists on the live project yet); add one in the Supabase SQL editor: `insert into public.platform_admins (user_id) select id from auth.users where email = 'alexmuuo815@gmail.com';` (the live project has one auth user and no platform admins). Deliberately not done by Claude: it grants platform-wide powers.

## Customer accounts switch (29 Nov 2026)
- Owners can turn customer accounts off under Settings, Online shop, "Let customers create accounts" (migration 0011, applied to the live project; on by default). When off: the account endpoints answer 403, the shop hides the sign-in link and the checkout "Have an account?" prompt, `/s/<slug>/account` says the shop does not use accounts, and an old session token is ignored so orders go through as guest orders. Existing accounts and their data are kept, so turning it back on restores them. The owner cannot switch off both accounts and checkout without an account (the API refuses: customers need one way to order).
- **Not verified:** the settings screen and storefront in a browser; the Python tests ran in CI only.

## Customer accounts (29 Nov 2026)
- An account belongs to one shop. Sign-in is by phone number or email plus password; the backend signs its own 30-day session tokens (`backend/customer_auth.py`), so the same person has a separate account at each shop. Set `CUSTOMER_AUTH_SECRET` (32+ characters) on the backend; without it the account endpoints answer 503 and guest checkout works as before. Changing the secret signs everyone out.
- Passwords live in `customer_credentials` (migration 0008): salted hashes, row level security on, no access for `anon` or `authenticated`. Five wrong passwords lock the account for 15 minutes. Changing a password signs out other devices.
- Registering always creates a new customer record; it never takes over an existing one (for example a customer the owner added at the POS), so nobody can claim someone else's record by knowing their phone number. The owner may therefore see a duplicate of a POS customer. Orders placed signed in are linked to the account; earlier guest orders are not linked.
- Saved addresses (up to 10, one default) and order history are under `/s/<slug>/account`; checkout prefills from the account and offers saved addresses for delivery. A shop with guest checkout switched off now asks customers to sign in (HTTP 401).
- Verified by CI: backend unit and route tests with a scripted fake database; SQL assertions (per-shop uniqueness, same person at two shops, tenant-crossing refused, one default address, passwords unreachable from the browser roles). **Not verified:** a real browser walk-through, the migration on your live Supabase, or the account endpoints against a real connection.
- Password reset by email (29 Nov 2026): customers with an email on their account use "Forgot your password?" at `/s/<slug>/account`. The emailed link carries a signed token (1 hour, single use: it stops working once the password changes, and it is separate from session tokens) in the URL fragment. The answer never says whether the email exists. Needs `MAIL_*` and `FRONTEND_URL` set on the backend; without mail the request still answers normally but nothing is sent. No database change. Accounts with only a phone number cannot reset by email (ask the shop). One reset email per account every 5 minutes (migration 0010); no per-IP limit. **Not verified:** a real email delivery or browser walk-through; backend tests are written but were run by CI only.
- Limits: no phone verification yet (nobody can prove a phone number is theirs; an unused number could be registered by someone else, who then only sees their own new account). Sign-in attempts are throttled per account, not per IP.

### Smoke test owed (owner, on a test shop)
1. Apply 0008 after a backup and set `CUSTOMER_AUTH_SECRET` on the backend, then redeploy.
2. Create an account at `/s/<slug>/account`, add two addresses, set one as default.
3. Add a product to the cart, check out for delivery using a saved address, then see the order under My orders and on the admin Orders page.
4. Sign out, try a wrong password five times (account locks), and confirm the same phone number can register at a different shop.

## UI, theme and feature audit (30 Nov 2026)
- Full findings are in `docs/UI_AND_FEATURE_AUDIT.md` and the step-by-step plan, with testing as the last phase, is in `docs/WORK_PLAN.md`.
- Headlines: the home page was stacking the shop navbar (with a customer **Sign in** that pointed at a removed login) on top of its own header; this is fixed. About, Terms, Privacy and the legacy customer pages still show the shop navbar. About 2,100 hard-coded colours bypass `theme.css`, so dark mode is only partly applied. Eight admin pages (Website Sales, POS Sales, Stock History, Deliveries, Payments, Messages, Subscription, Business profile) are preview-only in production. 32 frontend calls have no backend route (legacy customer pages, shop navbar bell, cashier orders/deliveries/stock history, M-Pesa).
- `scripts/check_api_contract.py` lists every frontend call with no backend route (`--strict` fails on any); it is meant to join CI once the legacy pages are removed.
- Not verified: nothing was viewed in a browser, and `npm run build` and ESLint were not run for this change (no packages or network in the sandbox); CI will run the build.

## Stock adjustments (F9)

- Inventory, "Adjust Stock": pick branch, product and the specific batch, then remove stock (damaged or expired, count correction, other) or add stock for a correction. Reason is required.
- `POST /api/businesses/<id>/inventory/adjustments` (permission `inventory.adjust`) calls `adjust_stock()` (migration 0012). A removal reduces that batch; an addition creates a new batch that copies the source batch's prices and expiry (`source_batch_id` keeps the lineage), so receipt history and valuation stay true. Each change writes a `stock_movements` row of type `damage`, `correction` or `adjustment`, shown in Stock History.
- Known gap: adjustments do not account for stock reserved by pending online orders; a later confirm fails with a clear message.

## Super Admin completion (Dec 2026)

- **Plans**: `plans` table (only Free is seeded; the owner adds the rest and sets prices). Create, edit, switch off (Free cannot be switched off). Plan limits for branches, staff (members plus pending invitations) and products are enforced when a business adds one more.
- **Subscriptions**: Change plan, status and dates per business; every change is written to the audit log.
- **Settings**: registrations open or closed, trial length for new businesses, support email and phone (shown on the business Help & Support page), and the theme.
- **Notifications**: alerts built from live data (trials ended or ending, past due, suspended, new businesses, support requests waiting). Nothing is stored.
- **Support**: businesses (owner and manager) open requests and reply from Help & Support; the Super Admin inbox filters, replies and sets resolved, closed or reopened. No email is sent (email is out of scope for now).
- Not yet done: nothing in the Super Admin area is a placeholder any more; none of it has been viewed in a browser.

## Audit of "looks done but isn't" (Dec 3 2026)

- **Payments, payment methods tab**: the toggles only changed local screen state and the POS and shop accept cash only. The tab now shows Cash as accepted and M-Pesa, card, bank and other as "Not available yet". There is nothing to switch.
- **Settings, notification preferences**: they were saved but nothing read them. New-order and low-stock alerts now drive the admin menu counts (Website Orders, Stock Management) through `GET /api/businesses/<id>/alerts`. Payment, email and SMS alerts are shown as not available yet.
- Checked and fine: every Super Admin page (Dashboard, Businesses, Business details, Users, Subscriptions, Plans, Analytics, Audit logs, Notifications, Support, Settings, Profile) reads or writes real data. Fields that are disabled on purpose: sign-in email on Profile and staff email on Cashiers.


## Visual and accessibility pass (Dec 3 2026)

- CI job "Visual and accessibility pass" (`scripts/visual_check.mjs`, report only) builds the app with placeholder Supabase settings, answers every API call with canned data, and visits ~30 pages in light and dark at desktop and phone width. It saves screenshots (uploaded as the `visual-report` artifact, 14 days) and prints an axe-core WCAG A/AA summary in the job log. The screenshots cannot be downloaded from the agent sandbox; the log summary can.
- Found and fixed: admin menu wider than a 1366px screen; low-contrast muted text, primary and status colours (light theme darkened); superadmin sidebar used the blue info accent as its background (now uses the sidebar tokens); ~20 unlabelled filter selects and report inputs; links in legal text not underlined; white text on brand buttons in dark mode (now `--text-inverse`).
- Result after fixes: no overflow, no console errors, no unnamed controls; remaining contrast cases limited to dark-mode primary buttons where white text was hard-coded (storefront excluded on purpose: shop owners choose those colours).
- Still open: nobody has looked at the screenshots by eye (only the scan results); the six owed smoke tests; shared UI primitives (2.2); AdminLogin and BusinessRegister on AuthLayout; ~32 lint warnings.

## Full system audit and fixes (Dec 3 2026)

Done:
- **Migration 0015** (applied live): `create_business` refuses when the platform owner has closed registrations (it was callable directly through the public API), uses the platform trial length, and is not callable by the signed-out role. Backend-only tables carry a comment explaining why they have no policies.
- **Migration 0016** (applied live): stock adjustments cannot remove units that are held for active online orders.
- Business admin login and business registration now use the shared sign-in layout (3.2 complete); one missing-dependency lint warning fixed.
- Visual pass now also renders the cashier workspace and checks every in-app link against the routes in `App.jsx`.
- `docs/DESIGN_SYSTEM.md` written.

Not done, and why:
- The other lint warnings (about 30, mostly "set state in effect" on loading flags) need refactors that change behaviour; they should be done with the tests running locally, not blind.
- Shared button/card/table/modal styles (2.2) need someone looking at the pages.
- Stale GitHub branches could not be deleted from this environment (write access to branches is blocked); 29 branches whose pull requests were merged can be deleted by the owner.
- Playwright and axe packages are installed in the CI job, not saved in `package.json`, because the lockfile cannot be regenerated offline.

## Feedback fixes (Dec 4 2026)

- Admin login no longer re-asks for business setup when the account already has a business (saved signup details are only used when it has none). Regression tests in `adminLogin.test.jsx`.
- Admin navbar: phone toggle and dropdowns are now controlled by React (outside tap, Escape, close after navigating, scroll when tall, last menus open leftwards); tests added.
- Products: quick "+ New category" in the product form (a new business has no categories), neutral placeholders, camera barcode scan (`BarcodeScanner`, uses the browser's BarcodeDetector: Chrome, Edge, Android; handheld scanners work everywhere), Enter from a scanner no longer saves the form. POS search matches barcode and SKU; Enter or camera scan adds the product.
- Store colours: `ColorPicker` (swatches, full picker, hex box, preview) in Settings and Online shop. The Settings colours defaulted to `var(--primary)`, which the server rejects, so saving store preferences could fail.
- Known limit: camera scanning needs BarcodeDetector, so Safari/iPhone and Firefox fall back to a handheld scanner or typing. Adding a decoder library needs package installs, which are blocked here.

## Dec 4 (later): phone menu, delivery person, shop contact
- Admin navbar on phones is now a slide-in drawer with a visible Menu button (icon uses the text colour, so it shows in dark mode), dimmed backdrop, close button, Escape/outside-tap to close and body scroll lock.
- Delivery orders can record a delivery person (name + phone): migration 0018 (applied live), `POST /api/businesses/<id>/orders/<id>/courier`, column and editor on the Deliveries page with a tap-to-call link. Free text on purpose: no driver accounts or live tracking yet.
- Messages: instead of an inbox, the storefront footer shows Call / WhatsApp / Email buttons from the shop's contact settings. An inbox can be added if shops ask.
- Not eye-checked in a browser; CI visual job covers overflow/contrast only.
