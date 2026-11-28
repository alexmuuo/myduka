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
| Storefront catalogue: public shop API, owner "Online shop" settings, `/s/<slug>` | Merged (PR #10) |
| Guest checkout: atomic order placement with stock reservation, pay on delivery or pickup | Merged (PR #11) |
| Owner order fulfilment: confirm, progress, cancel, record payment, with batch-safe stock handling | Merged (PR #12) |
| In-app new-order alert: count of pending online orders on the admin navigation (refreshes every 30 s) | In the order-badge PR |

## Migrations (run in order in the Supabase SQL editor, after a backup; all are additive and idempotent)
`0001` baseline (existing project: do not run, stamp it), `0002_batch_inventory`, `0003_business_foundation`, `0004_customer_profile_fields`, `0005_storefront_foundation`, `0006_place_online_order`, `0007_online_order_fulfilment`. Files are in `backend/migrations/sql/`.

## Verified vs not
- GitHub Actions runs on every push and pull request: the backend tests, the production frontend build, and a **database job** that applies migrations 0001 to 0007 (each twice) to an empty PostgreSQL 16, then runs assertion tests for order placement and for confirm, progress, cancel and payment (stock deduction, same-batch restore, rollback on shortage, tenant isolation, privileges), the real storefront catalogue query, and a 10-way concurrency race for the last unit of stock. All pass.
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
- Storefront checkout is guest-only and pay on delivery or pickup; customer accounts are step B2.
- The ten legacy route files and three legacy auth modules (admin, cashier, customer) were deleted on 29 Nov 2026; nothing imported them. Some ORM models for old tables remain and are stale (the database is the source of truth).
- ORM models for some tables are stale compared with the database (the database is the source of truth).

## Next
1. Email or SMS alerts for new orders (needs a provider: for example Africa's Talking for SMS, or Resend/SMTP for email).
2. Step B2: customer accounts per business, saved addresses, order history.
3. M-Pesa STK push and callback; email and notifications.
4. Super Admin analytics; end-to-end tests; production readiness.

## New-order email alerts (29 Nov 2026)
- `backend/order_notifications.py` emails the shop (storefront contact email, else the active owners' account emails) when an online order is placed. Best effort: it runs after the order commits, never fails the order, and does nothing until MAIL_SERVER, MAIL_USERNAME and MAIL_PASSWORD are set on the backend. Unit-tested with fake mailers; no real SMTP delivery has been tested. SMS is not built yet.
