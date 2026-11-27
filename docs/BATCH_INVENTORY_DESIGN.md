# Batch Inventory Design (PROPOSAL, nothing applied)

Status: **APPROVED 27 Nov 2026** (charge the price of the batch being sold; FEFO with FIFO fallback; logic in Postgres functions; fractional deductions for portion sales). Implemented in `backend/migrations/sql/0002_batch_inventory.sql`.

**Verification:** `0001` and `0002` were run on a local PostgreSQL 16 with Supabase stand-ins, and `backend/migrations/tests/batch_inventory_test.sql` passes: two-batch receipt, multi-batch sale with per-batch cost, double-allocation refused, oversell refused with full rollback, wrong-business refused, FEFO vs FIFO, transfer carrying batch prices, sale reversal (idempotent), reconciliation view empty, RLS hides cost data from cashiers and other businesses, clients cannot call the functions or write directly, and two simultaneous sales cannot oversell. NOT verified: behaviour on a real Supabase project (managed roles and default privileges may differ) and the Flask routes, which are not written yet.

Differences from the sketch below: `stock_receipts.received_by` is nullable (system opening receipts), allocations have `reversed_at`, transfers have `notes`, and the functions are `receive_stock`, `allocate_sale_stock`, `reverse_sale_allocations`, `execute_stock_transfer`, `next_batch_for_sale`, `inventory_policy`. Transfers are immediate (completed in one transaction); a two-step pending/in-transit flow is possible later because the status column already allows it. Policy lives in `business_settings.settings -> inventory -> allocation` (`fefo` default, `fifo`). Backend rule: the cashier price comes from `next_batch_for_sale`, and `allocate_sale_stock` is called inside the same transaction that inserts the sale.

## 1. Fit with the existing schema

- Tenant pattern already in the DB: every child table has `business_id` and uses **composite foreign keys** `(x_id, business_id) -> parent(id, business_id)`, so a row can never point at another business's parent. New tables follow the same rule.
- Keep `products` (catalogue, default `buying_price` / `price`), `branch_product_stock` (becomes a **maintained aggregate** of batch remaining quantity), and `stock_movements` (ledger; each batch event writes a row).
- `pos_sale_items.buying_price` today is one cost per line. It stays for compatibility, but the truth becomes the allocation rows below. For a multi-batch line it holds the weighted average cost.
- `purchase_receipt_items` has a buying price but no selling price, expiry or remaining quantity. Receipts against a purchase order will create batches; direct receipts (no PO) are also needed.

## 2. New tables

```sql
-- One row per stock receipt event (with or without a purchase order)
create table public.stock_receipts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  branch_id uuid not null,
  supplier_id uuid,
  purchase_receipt_id uuid,
  reference text not null,                       -- transaction reference
  received_by uuid not null references auth.users(id),
  received_at timestamptz not null default now(),
  notes text,
  created_at timestamptz not null default now(),
  unique (id, business_id),
  unique (business_id, reference),
  foreign key (branch_id, business_id) references branches(id, business_id),
  foreign key (supplier_id, business_id) references suppliers(id, business_id),
  foreign key (purchase_receipt_id, business_id) references purchase_receipts(id, business_id)
);

-- One row per product per receipt. Prices live here and are never overwritten.
create table public.stock_batches (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  branch_id uuid not null,
  product_id uuid not null,
  receipt_id uuid not null,
  batch_number text not null,
  quantity_received numeric(12,3) not null check (quantity_received > 0),
  quantity_remaining numeric(12,3) not null,
  buying_price numeric(12,2) not null check (buying_price >= 0),
  selling_price numeric(12,2) not null check (selling_price >= 0),
  expiry_date date,
  source_batch_id uuid,                          -- set for transferred-in batches
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (quantity_remaining >= 0 and quantity_remaining <= quantity_received),
  unique (id, business_id),
  unique (business_id, branch_id, product_id, batch_number),
  foreign key (branch_id, business_id) references branches(id, business_id),
  foreign key (product_id, business_id) references products(id, business_id),
  foreign key (receipt_id, business_id) references stock_receipts(id, business_id),
  foreign key (source_batch_id, business_id) references stock_batches(id, business_id)
);
create index on public.stock_batches (business_id, branch_id, product_id, received_at)
  where quantity_remaining > 0;                  -- fast FIFO/FEFO scan

-- Which batch(es) each sale line came from, with the cost at that time
create table public.sale_item_batch_allocations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  sale_item_id uuid not null,
  batch_id uuid not null,
  quantity numeric(12,3) not null check (quantity > 0),
  unit_cost numeric(12,2) not null,              -- batch buying price snapshot
  unit_price numeric(12,2) not null,             -- price charged snapshot
  created_at timestamptz not null default now(),
  foreign key (sale_item_id, business_id) references pos_sale_items(id, business_id),
  foreign key (batch_id, business_id) references stock_batches(id, business_id)
);

-- Transfers between branches, batch-aware
create table public.stock_transfers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  reference text not null,
  from_branch_id uuid not null,
  to_branch_id uuid not null,
  status text not null default 'pending'
    check (status in ('pending','in_transit','completed','cancelled')),
  initiated_by uuid not null references auth.users(id),
  completed_by uuid references auth.users(id),
  initiated_at timestamptz not null default now(),
  completed_at timestamptz,
  check (from_branch_id <> to_branch_id),
  unique (id, business_id),
  unique (business_id, reference),
  foreign key (from_branch_id, business_id) references branches(id, business_id),
  foreign key (to_branch_id, business_id) references branches(id, business_id)
);
create table public.stock_transfer_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  transfer_id uuid not null,
  product_id uuid not null,
  source_batch_id uuid not null,
  destination_batch_id uuid,                     -- created on completion, same prices
  quantity numeric(12,3) not null check (quantity > 0),
  foreign key (transfer_id, business_id) references stock_transfers(id, business_id),
  foreign key (product_id, business_id) references products(id, business_id),
  foreign key (source_batch_id, business_id) references stock_batches(id, business_id),
  foreign key (destination_batch_id, business_id) references stock_batches(id, business_id)
);
```

All five get RLS enabled, with the same member/role policy pattern as existing tables (`is_business_member`, `has_business_role`). No updates or deletes on batches or allocations from the client: history is append-only apart from `quantity_remaining`.

## 3. Allocation and concurrency

All stock-changing work runs in Postgres functions called by Flask in one transaction, so Flask and any future client share one code path:

- `receive_stock(...)`: inserts receipt + batches, adds to `branch_product_stock`, writes `stock_movements` (`purchase`).
- `allocate_sale_stock(sale_item_id, branch_id, product_id, qty)`: `SELECT ... FROM stock_batches WHERE ... AND quantity_remaining > 0 ORDER BY <policy> FOR UPDATE`, walks batches, decrements, inserts allocation rows, decrements the aggregate, writes `stock_movements` (`sale`). Raises if stock is short unless the business allows negative stock (setting already exists: `allow_negative_stock`, default false).
- `complete_transfer(transfer_id)`: moves quantity out of source batches and creates destination batches that **copy buying and selling price**, with `source_batch_id` set, so cost history survives.
- Sale void: reverses allocations back into the same batches.
- Idempotency: sale number is already unique per branch; the allocation function refuses to run twice for the same sale item.

Policy order: **FEFO** (`expiry_date nulls last, received_at`) when a batch has an expiry, otherwise **FIFO** (`received_at`). Stored as a setting (`inventory.allocation`: `fifo|fefo`, default `fefo`).

## 4. Migration of existing stock

Databases are expected empty, so no backfill is needed. For safety the migration would create one "opening" receipt and batch per existing non-zero `branch_product_stock` row, priced from the catalogue, so a populated database keeps working.

## 5. Decisions I need from you

1. **Selling price per batch vs catalogue price at the POS.** When a product has two open batches at different selling prices, which does the cashier charge? Option A: the price of the batch being sold (cashier sees the price change mid-cart). Option B: the catalogue price, with batch selling price used for valuation only. Recommended: A for the oldest open batch, shown to the cashier before the sale.
2. **Policy default** FEFO-then-FIFO, as above?
3. **Logic in Postgres functions** (recommended: atomic, one place) or in Flask code only?
4. **Portion sales** (`allow_portion_sales`): deduct fractional units from batches, as the schema already stores 3 decimal places?

After approval the work is: migration SQL (reviewed, with backup before applying), backend routes for receipts, batches, valuation and transfers, then the POS integration.

## 6. Backend API (implemented 27 Nov 2026)

All under `/api/businesses/<business_id>/inventory`. The business in the URL must match the business the user was verified for; every query also filters by `business_id`. Writes go through the database functions in one transaction.

| Method and path | Permission | Purpose |
|---|---|---|
| `GET /stock?branch_id=` | `inventory.view` | Quantities per branch and product (no cost data) |
| `GET /next-price?branch_id=&product_id=` | `sales.create` | Selling price of the batch the next sale would use (no cost) |
| `POST /receipts` | `inventory.receive` | Receive stock as new batches (prices per line; catalogue defaults if omitted) |
| `GET /receipts`, `GET /receipts/<id>` | `inventory.view_cost` | Receipt history and detail with batches |
| `GET /batches?branch_id=&product_id=&include_empty=&expiring_before=` | `inventory.view_cost` | Individual batches with remaining quantity and prices |
| `GET /valuation?branch_id=` | `inventory.view_cost` | Stock value at batch cost and at selling price |
| `GET /profitability?branch_id=&from=&to=` | `reports.view` + `inventory.view_cost` | Revenue, cost and gross profit per batch from real allocations |
| `POST /transfers` | `inventory.transfer` | Move stock between branches, carrying batch prices |
| `GET /transfers`, `GET /transfers/<id>` | `inventory.transfer` (detail also `inventory.view_cost`) | Transfer history; detail shows batch costs |

New permission `inventory.view_cost` (owner, admin, manager). Cashiers do not get it, so they never see buying prices.

Error handling: stock shortages return 409 with the shortage; invalid references (another business's branch or product), duplicate references and bad values return 400/409; unexpected database errors return a generic 500 and are logged.

Verification: every SQL statement in `backend/inventory_queries.py` was run against a real PostgreSQL 16 with `backend/migrations/tests/check_inventory_queries.py` (all passing), and the validation and error-mapping helpers were tested with Flask stubbed. NOT verified: the Flask routes running inside the real app (Flask is not installed in the build workspace), and the frontend is not wired to these endpoints yet.
