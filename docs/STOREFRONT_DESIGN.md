# Customer storefront: audit, decisions and plan (Phase 6)

## Audit (Nov 28, 2026)
- The storefront pages (`src/pages/storefront/*`) had **no backend**: products were a hard-coded empty list, carts live in browser `localStorage`, and `/store/<slug>` was the URL.
- The database already has the tables needed: `storefront_settings` (slug, published flag, delivery/pickup, minimum order, guest checkout), `customers` (with `auth_user_id`, one row per business), `customer_addresses`, `online_orders`, `online_order_items`, `online_order_payments`, `order_status_history`.
- Missing: a way to choose which branch serves online orders, any stock reservation, and online-order batch allocation. Carts are not stored server-side (they stay in the browser until checkout).

## Decisions (owner, Nov 28, 2026)
1. **One online fulfilment branch per business**, chosen by the owner (Main Branch until chosen). The shop shows that branch's stock and orders go to it. If the chosen branch is later deactivated, ordering is disabled rather than silently using another branch.
2. **Reserve at order, deduct on confirm.** Placing an order reserves stock; confirming deducts from batches (FEFO then FIFO, recording batch cost); cancelling releases the reservation or restores the batches.
3. **Pay on delivery or pickup first.** M-Pesa STK push comes later with the payment-callback phase.
4. **Shop URLs are `/s/<slug>`**; old `/store/<slug>` links redirect.

## Pricing and availability rules
- Price shown = selling price of the next saleable batch at the fulfilment branch (the same rule the POS uses). The catalogue default price is never shown.
- Available = branch stock minus active reservations, never below zero. With no stock there is no price and the product shows as out of stock.
- Public endpoints never return buying prices, batch costs or other businesses' data, and only serve a **published** shop of an **active** business.

## Steps
| Step | Content | Status |
|---|---|---|
| A | Migration `0005` (fulfilment branch column, `stock_reservations`), public catalogue API, owner "Online shop" settings, shop pages load live data, `/s/<slug>` routes | Built, needs live test |
| B1 | Guest checkout (pay on delivery or pickup): `place_online_order` Postgres function (atomic; locks stock rows in a stable order; reserves stock; prices from the next batch), `POST /api/storefront/<slug>/orders`, checkout page wired | Built; SQL verified on PostgreSQL in CI |
| B2 | Customer sign-up/sign-in per business, saved addresses, order history | Next |
| C | Owner confirm / progress / cancel / record payment on the Orders page: stock is deducted from batches (FEFO/FIFO, cost recorded) on confirm, released or restored to the same batches on cancel, with status history. Migration `0007`, `POST .../orders/<id>/confirm\|status\|cancel\|payment` (`orders.manage`) | Built; SQL verified on PostgreSQL in CI |
| D | M-Pesa STK push and callback | Later phase |

## API (step A)
Public: `GET /api/storefront/<slug>`, `/categories`, `/products` (search, category_id, limit, offset), `/products/<id>`.
Owner (settings permissions): `GET` and `PUT /api/businesses/<id>/storefront`.

## Applying
Run `backend/migrations/sql/0005_storefront_foundation.sql` in the Supabase SQL editor after 0003 and 0004 (back up first; it is additive and idempotent).

## Order placement rules (B1)
- Guests only for now. A shop with "allow guest checkout" off cannot take orders until B2.
- Only `cash` (pay on delivery or pickup) is accepted. The browser sends product and quantity only; prices, totals and stock are decided in the database.
- The line price is the next batch's selling price at order time. Stock is deducted from batches on confirmation (step C), FEFO then FIFO, so a large order can span batches; the customer still pays the quoted price.
- Abuse guard: a phone number can have at most 3 pending orders within 24 hours. Reservations hold stock until the owner confirms or cancels the order from the Orders page, so someone must watch the pending orders.
- Error messages from the database are only shown to customers when they start with `ORDER:`; everything else is logged and shown as a generic failure.

## Fulfilment rules (step C)
- Confirm: only a pending order. Takes stock from batches by the business policy (FEFO then FIFO), records the batch and cost used per line, deducts branch stock, writes stock movements, marks reservations committed. If stock was lost after the order was placed, confirm fails as a whole with a clear message and nothing changes; the owner can then cancel.
- Progress: confirmed, processing, ready, then dispatched (delivery) or collected (pickup), then delivered. No skipping.
- Cancel: a pending order just releases its reservation; a confirmed order puts the stock back into the same batches and writes return movements. Refused once delivered, or once payment has been recorded (no refund flow yet).
- Record payment: cash, M-Pesa (manual reference), card, bank or other, only after confirmation; the order becomes paid.

## Known limits
- The cart is still stored in the browser; only the final order is saved on the server.
- Portion sales are not offered online (the POS has them disabled too, pending batch-specific portion pricing).
- Expired batches are not filtered out of the shop price, matching current POS behaviour.
