# MyDuka Repository Audit (Phase 1)

Audited: `main` at `cf08cf9`, 26 Nov 2026. Method: static reading of source, import and compile checks. **Nothing was run against a live database or Supabase project**, so anything that depends on the live database is marked UNVERIFIED.

Status keys: **COMPLETE** (code present, not runtime-tested), **PARTIAL**, **FRONTEND ONLY**, **LEGACY** (present but single-tenant Agrovet code, not registered), **MISSING**, **UNVERIFIED**.

## 1. What is actually registered

`backend/app.py` registers only five blueprints: `business_bp`, `branch_bp`, `superadmin_bp`, `profile_bp`, `category_bp`. These are the only live API surface.

Eleven other route files exist (~14,000 lines: `admin_routes`, `admin_pos_sales`, `admin_auth_routes`, `cashier_routes`, `cashier_sales`, `customer_routes`, `order_routes`, `payment_routes`, `product_routes`, `message_routes`, `notification`). None are registered. **None reference `business_id` at all**, they use integer IDs, a separate `admin_required` / cashier / customer auth, and `product_routes` writes images to a local directory (not workable on Vercel serverless). They are single-tenant Agrovet code and must be rewritten module by module, never registered as-is.

## 2. Module table

| Module | Frontend | Backend | Database | Integration | Status | Remaining work |
|---|---|---|---|---|---|---|
| Auth (Supabase token verify) | Supabase client, `api.js` interceptor adds `X-Business-ID` | `auth.py`: bearer token verified against Supabase `/auth/v1/user`; decorators for platform admin, business member, permission | `business_members`, `platform_admins` | Wired | PARTIAL | Roles in code are owner/admin/manager/cashier; handover also needs customer role. A Supabase round trip per request (latency). |
| Business registration | `BusinessRegister.jsx` | `POST /api/businesses` calls Supabase RPC `create_business` | `businesses`, `business_members`, `business_settings` | Wired | UNVERIFIED | The RPC is **not in the repo**. Its behaviour (owner membership, default settings, main branch) cannot be verified or reproduced from source. |
| Business profile / settings | `seller/Settings.jsx`, `Profile.jsx` | `PATCH /api/businesses/<id>`, `GET/PATCH .../settings` | `business_settings` (JSONB) | Wired | PARTIAL | Needs runtime test. |
| Branches | `seller/Branches.jsx` | list/create in `business_routes`, update/status in `branch_routes` | `branches` | Wired | PARTIAL | Create allowed for manager; confirm intended. Branch routes split across two files. |
| Staff / roles | `seller/Cashiers.jsx` | invite, update, status endpoints | `business_members`, `branch_staff` | Wired | PARTIAL | Uses Supabase admin invite; needs runtime test. |
| Categories | `seller/Categories.jsx` | `category_routes` (5 endpoints) | `categories` | Wired | PARTIAL | Runtime test. |
| Products | `seller/Products.jsx` | **only legacy, unregistered** | `products` model has `business_id` | Not wired | LEGACY / MISSING | Rewrite as tenant-scoped, Supabase Storage images, UUID ids. |
| Inventory / stock | `seller/Inventory.jsx`, `StockHistory.jsx` | none live | `branch_product_stock`, `stock_movement` models | Not wired | FRONTEND ONLY | Replace with batch model (see section 5). |
| Stock transfers | `seller/StockTransfers.jsx` | none live | `stock_transfer` model | Not wired | FRONTEND ONLY | Batch-aware transfers. |
| Cashier POS and sales | `cashier/*` | legacy `cashier_*`, `admin_pos_sales` unregistered | `cashier_sale*` models | Not wired | LEGACY | Rebuild after batch inventory. |
| Payments / M-Pesa | `Checkout.jsx` | legacy `payment_routes` unregistered | `payment` model | Not wired | LEGACY | Secure callback verification, tenant-scoped credentials. |
| Customer storefront and orders | `storefront/*`, customer pages | legacy `customer_routes`, `order_routes` unregistered | `customer`, `order` models | Not wired | LEGACY | Per-business customers (decision on file), `/s/<slug>` URLs. |
| Reports | `seller/Reports.jsx` | none | none | Not wired | FRONTEND ONLY | After sales and batches. |
| Super Admin | 12 pages | only `/me` and `/dashboard` live | `platform_admins` | Partial | PARTIAL | Businesses, users, plans, subscriptions, audit logs, support, notifications, settings endpoints missing. No subscription tables. |
| Messages / notifications | pages exist | legacy, unregistered | models exist | Not wired | LEGACY | Later phase. |
| Themes | `ThemeContext`, `ThemeSwitcher`, `theme.css` | none | none | Local only | PARTIAL | Preference is not stored per user (requirement). |

## 3. Critical problems

1. **Business creation depends on an unversioned Supabase RPC.** Anyone deploying a fresh Supabase project gets a broken registration flow, and its default-settings behaviour cannot be audited.
2. **No usable migrations.** `backend/migrations/env.py` expects Flask-Migrate (`current_app.extensions['migrate']`), but `extensions.py` never creates `Migrate`, Flask-Migrate/Alembic is not in `requirements.txt`, and `migrations/versions/` does not exist. The schema is therefore defined only by models plus whatever was run by hand in Supabase.
3. **`models/__init__.py` imports only 6 of 22 model modules.** Any metadata-driven migration or `create_all` would miss the rest.
4. **Unregistered legacy routes have no tenant scoping** (0 `business_id` references). Registering any of them would break isolation.
5. **No batch inventory exists.** `branch_product_stock` is a single balance per product and branch; sale and transfer models carry no batch cost.
6. **CORS origin is hardcoded** (`myduka-zeta.vercel.app`) alongside the `CORS_ORIGINS` env var.
7. **Duplicate `vercel.json` / `backend/api/index.py`** next to the root versions; confirm which is deployed.
8. `backend/config.py` is empty; `app.py` reads env directly.

## 4. Security and tenant isolation

Good: every live business route uses `business_member_required` or `business_permission_required`; membership is looked up server-side from the verified token; the `X-Business-ID` header is only accepted if the user has an active membership; path `business_id` is compared with the header (`check_business_access`); `role` has a DB check constraint; `branch_staff` uses composite foreign keys so a branch and a member must belong to the same business.

Risks:
- Tenant isolation currently rests on application code only. RLS state in Supabase is UNVERIFIED (the Flask connection normally bypasses it; it matters if the frontend ever queries Supabase directly).
- A Supabase network call on every request, with no caching and a 15 s timeout.
- Local file image storage in legacy product code.
- Legacy auth systems (`admin_auth`, `cashier_auth`, `customer_auth`) compete with Supabase auth and should not be revived.

## 5. Batch inventory readiness

Missing entirely: `stock_receipts`, `stock_batches` (remaining quantity, buying and selling price, expiry, supplier, receipt reference), `sale_item_batch_allocations` (per-batch quantity and cost), batch-aware `stock_transfer_items`, inventory policy setting (FEFO/FIFO), and `SELECT ... FOR UPDATE` allocation. Existing `branch_product_stock` and `stock_movement` should be kept as history and either derived from batches or migrated into them.

## 6. Recommended order

1. Make the schema reproducible: add Flask-Migrate wiring, import all models, capture a baseline migration of the **current live schema** (needs a schema dump from the Supabase project), and put the `create_business` function under version control. Do not apply anything to production without a backup.
2. Finish Phase 2 against a real database: register, create business, roles, protected routes, tested end to end.
3. Products (tenant-scoped, Storage images), then branch inventory with batches, then transfers.
4. POS sales, payments, M-Pesa, storefront, reports, Super Admin endpoints, per the handover phases.

## 7. Files needing attention first

`backend/app.py`, `backend/extensions.py`, `backend/models/__init__.py`, `backend/migrations/*`, `backend/requirements.txt`, `backend/routes/business_routes.py` (create_business), `backend/auth.py`, `backend/config.py`, `vercel.json` (root and `backend/`), `backend/api/index.py`; later all eleven unregistered route files and the models for stock, transfers and sales.

## 8. What this audit did not do

No code was run against Supabase or a database. Frontend pages were mapped by file and API-call grep, not each read line by line. Table, index and RLS state in the live database are UNVERIFIED.

## 9. Follow-up fixes (26 Nov 2026)

- Added `supabase>=2,<3` to the root `requirements.txt` (`business_routes.py` imports it at module load; it was only in `backend/requirements.txt`). Confirm which requirements file Vercel installs.
- Wired Flask-Migrate (`extensions.migrate`, `migrate.init_app` in `app.py`), added it to `backend/requirements.txt`, and made `migrations/env.py` import every model module. UNVERIFIED: not executed here (Flask is not installed in this workspace); run `flask --app backend/app.py db heads` locally first. Models that were never imported before may reveal conflicts.
- Documented `SUPABASE_SECRET_KEY` in `backend/.env.example`.
- Still needed: baseline migration from the live schema and the `create_business` SQL function under version control.

## 10. Live database findings (27 Nov 2026, from a catalog dump of the Supabase project)

The earlier audit could not see the database. Now verified from the dump:

- **37 public tables, RLS enabled on all, 60 policies, 8 report views**, plus helper functions `is_business_member`, `has_business_role`, `can_access_branch`, `create_business`, `handle_new_user` (trigger on `auth.users` that creates the profile). Tables are estimated empty (row counts ~0).
- **`create_business` is verified.** It creates the business, an `owner` membership, a "Main Branch" and a 14-day trial subscription. It does **not** create a `business_settings` row. Verified: the settings GET creates it on first read and PUT upserts it, and both now go through a race-safe `get_or_create_settings` helper.
- **The ORM models do not match the live schema.** DB has `pos_sales`, `pos_sale_items`, `online_orders`, `purchase_orders`, `suppliers`, `subscriptions`, `storefront_settings`, `customer_addresses`, etc. The models describe `cashier_sales`, `orders`, `stock_transfers`, `cashier`... There is no `stock_transfers` table in the database. `business_settings` in the DB has an `id` primary key and typed columns; the model uses `business_id` as primary key with a JSONB blob. **Treat the database as the source of truth; models for unlisted tables are stale.**
- **Batch inventory is confirmed absent.** `purchase_receipt_items` has `buying_price` but no selling price, remaining quantity or expiry; `branch_product_stock` is a single balance; `pos_sale_items` stores one `buying_price` per line (no per-batch allocation).
- Overlapping duplicate RLS policies exist (for example five on `business_settings`). Permissive policies are OR-ed, so this is not a hole, but it should be cleaned up deliberately.
- No `alembic_version` table: migrations have never been applied.

### Migration baseline

`backend/migrations/sql/0001_baseline_schema.sql` + `versions/0001_baseline.py` reproduce this schema for a fresh Supabase project. For the existing project, **do not run it**; mark it applied with `flask db stamp 0001_baseline`. UNVERIFIED: the SQL was generated from catalog data and never executed (policies are emitted as PERMISSIVE; verify on a scratch Supabase project first).

`migrations/env.py` now refuses to autogenerate drops for objects the models don't describe. Because the models are stale, write new migrations as reviewed SQL, not autogenerate.
