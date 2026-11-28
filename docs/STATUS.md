# MyDuka project status

Last updated: 28 Nov 2026. Everything below is merged to `main` unless it says otherwise.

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
| Storefront catalogue: public shop API, owner "Online shop" settings, `/s/<slug>` | Merged with PR #10 |

## Migrations (run in order in the Supabase SQL editor, after a backup; all are additive and idempotent)
`0001` baseline (existing project: do not run, stamp it), `0002_batch_inventory`, `0003_business_foundation`, `0004_customer_profile_fields`, `0005_storefront_foundation`. Files are in `backend/migrations/sql/`.

## Verified vs not
- CI (GitHub Actions) runs the backend tests and the production frontend build on every push and pull request; both pass on `main`.
- **Never run against a live database:** all SQL migrations, the POS sale and void, customers, orders, reports and the storefront queries. Nothing here has been smoke-tested with real data. Vercel previews were blocked by the account's build rate limit.

## Smoke tests still owed (owner, on a test business)
1. POS: receive stock, cash sale, check history, void, confirm stock is restored to the same batch.
2. Customers: create and edit as owner and manager.
3. Orders: list and detail as owner, manager and cashier.
4. Reports: reconcile totals against known sales and stock.
5. Storefront: publish under Settings, Online shop; open `/s/<address>`; check prices match the next batch; unpublish and confirm it disappears.

## Known limits
- M-Pesa and portion sales are disabled at the POS; online orders cannot yet be confirmed, fulfilled or cancelled.
- An owner who sells at the POS gets a `branch_staff` row created for that branch (the sales table requires one).
- Cart and checkout on the storefront are still browser-only.
- Ten legacy route files are not registered and are not used: `admin_auth_routes`, `admin_pos_sales`, `admin_routes`, `cashier_routes`, `cashier_sales`, `customer_routes`, `message_routes`, `notification`, `order_routes`, `payment_routes`. They should be rewritten as business-scoped code or deleted.
- ORM models for some tables are stale compared with the database (the database is the source of truth).

## Next
1. Storefront step B: customer accounts per business, addresses, checkout, order placement with stock reservation (`docs/STOREFRONT_DESIGN.md`).
2. Step C: owner confirm / fulfil / cancel with batch deduction and restore.
3. M-Pesa STK push and callback; email and notifications.
4. Super Admin analytics; end-to-end tests; production readiness.
