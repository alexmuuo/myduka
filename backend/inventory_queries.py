"""SQL for the batch inventory API.

Plain strings with named parameters (:name) and no Flask or SQLAlchemy
imports, so the statements can be tested against a real PostgreSQL
(see migrations/tests/). Every statement filters on business_id.
Dynamic WHERE clauses are assembled only from fixed fragments below;
user input is always passed as a bound parameter, never concatenated.
"""


# ============================================================
# STOCK WRITES (call the database functions from migration 0002)
# ============================================================

RECEIVE_STOCK = """
SELECT public.receive_stock(
    :business_id,
    :branch_id,
    :user_id,
    CAST(:items AS jsonb),
    :supplier_id,
    :reference,
    :notes,
    NULL
) AS receipt_id
"""

EXECUTE_TRANSFER = """
SELECT public.execute_stock_transfer(
    :business_id,
    :from_branch_id,
    :to_branch_id,
    :user_id,
    CAST(:items AS jsonb),
    :reference,
    :notes
) AS transfer_id
"""

# Batch-safe stock adjustment (damage, count correction, other). Returns the
# reference that every resulting stock movement carries.
EXECUTE_ADJUSTMENT = """
SELECT public.adjust_stock(
    :business_id,
    :branch_id,
    :user_id,
    :movement_type,
    :reason,
    CAST(:items AS jsonb),
    :reference
) AS reference
"""

ADJUSTMENT_MOVEMENTS = """
SELECT
    m.id,
    m.product_id,
    p.name AS product_name,
    p.unit,
    m.movement_type,
    m.previous_stock,
    m.quantity_changed,
    m.new_stock,
    m.reference,
    m.notes,
    m.created_at
FROM public.stock_movements m
JOIN public.products p
  ON p.id = m.product_id AND p.business_id = m.business_id
WHERE m.business_id = :business_id
  AND m.branch_id = :branch_id
  AND m.reference = :reference
  AND m.movement_type IN ('adjustment', 'damage', 'correction')
ORDER BY m.created_at, m.id
"""

# Catalogue defaults, used only when a receipt line omits its prices.
PRODUCT_DEFAULT_PRICES = """
SELECT id, buying_price, price AS selling_price
FROM public.products
WHERE business_id = :business_id
  AND id = ANY(CAST(:product_ids AS uuid[]))
"""


# ============================================================
# RECEIPTS
# ============================================================

_RECEIPT_FROM = """
FROM public.stock_receipts r
JOIN public.branches br
  ON br.id = r.branch_id AND br.business_id = r.business_id
LEFT JOIN public.suppliers s
  ON s.id = r.supplier_id AND s.business_id = r.business_id
LEFT JOIN public.stock_batches b
  ON b.receipt_id = r.id AND b.business_id = r.business_id
WHERE r.business_id = :business_id
"""


def receipt_list(branch=False, date_from=False, date_to=False):
    where = ""
    if branch:
        where += " AND r.branch_id = :branch_id"
    if date_from:
        where += " AND r.received_at >= :date_from"
    if date_to:
        where += " AND r.received_at < :date_to"

    rows = f"""
SELECT r.id, r.reference, r.branch_id, br.name AS branch_name,
       r.supplier_id, s.name AS supplier_name, r.received_by,
       r.received_at, r.notes,
       COUNT(b.id) AS item_count,
       COALESCE(SUM(b.quantity_received * b.buying_price), 0) AS total_cost
{_RECEIPT_FROM}{where}
GROUP BY r.id, br.name, s.name
ORDER BY r.received_at DESC, r.id DESC
LIMIT :limit OFFSET :offset
"""
    count = f"""
SELECT COUNT(*) AS total
FROM public.stock_receipts r
WHERE r.business_id = :business_id{where}
"""
    return rows, count


RECEIPT_DETAIL = """
SELECT r.id, r.reference, r.branch_id, br.name AS branch_name,
       r.supplier_id, s.name AS supplier_name, r.received_by,
       r.received_at, r.notes
FROM public.stock_receipts r
JOIN public.branches br
  ON br.id = r.branch_id AND br.business_id = r.business_id
LEFT JOIN public.suppliers s
  ON s.id = r.supplier_id AND s.business_id = r.business_id
WHERE r.business_id = :business_id AND r.id = :receipt_id
"""

RECEIPT_BATCHES = """
SELECT b.id, b.batch_number, b.product_id, p.name AS product_name,
       p.sku, b.quantity_received, b.quantity_remaining,
       b.buying_price, b.selling_price, b.expiry_date
FROM public.stock_batches b
JOIN public.products p
  ON p.id = b.product_id AND p.business_id = b.business_id
WHERE b.business_id = :business_id AND b.receipt_id = :receipt_id
ORDER BY p.name, b.batch_number
"""


# ============================================================
# BATCHES, STOCK AND VALUATION
# ============================================================

def batch_list(branch=False, product=False, include_empty=False,
               expiring_before=False):
    where = ""
    if branch:
        where += " AND b.branch_id = :branch_id"
    if product:
        where += " AND b.product_id = :product_id"
    if not include_empty:
        where += " AND b.quantity_remaining > 0"
    if expiring_before:
        where += " AND b.expiry_date IS NOT NULL" \
                 " AND b.expiry_date <= :expiring_before"

    rows = f"""
SELECT b.id, b.batch_number, b.branch_id, br.name AS branch_name,
       b.product_id, p.name AS product_name, p.sku,
       b.quantity_received, b.quantity_remaining,
       b.buying_price, b.selling_price,
       b.quantity_remaining * b.buying_price AS cost_value,
       b.expiry_date, b.received_at, b.receipt_id, b.source_batch_id
FROM public.stock_batches b
JOIN public.branches br
  ON br.id = b.branch_id AND br.business_id = b.business_id
JOIN public.products p
  ON p.id = b.product_id AND p.business_id = b.business_id
WHERE b.business_id = :business_id{where}
ORDER BY b.received_at DESC, b.id DESC
LIMIT :limit OFFSET :offset
"""
    count = f"""
SELECT COUNT(*) AS total
FROM public.stock_batches b
WHERE b.business_id = :business_id{where}
"""
    return rows, count


def stock_levels(branch=False):
    """Quantities only (no cost), safe for cashiers."""
    where = " AND s.branch_id = :branch_id" if branch else ""
    return f"""
SELECT s.branch_id, br.name AS branch_name, s.product_id,
       p.name AS product_name, p.sku, p.barcode, p.unit,
       s.quantity, s.reorder_level,
       (s.quantity <= s.reorder_level) AS is_low
FROM public.branch_product_stock s
JOIN public.branches br
  ON br.id = s.branch_id AND br.business_id = s.business_id
JOIN public.products p
  ON p.id = s.product_id AND p.business_id = s.business_id
WHERE s.business_id = :business_id{where}
ORDER BY br.name, p.name
"""


def valuation(branch=False):
    where = " AND b.branch_id = :branch_id" if branch else ""
    return f"""
SELECT b.branch_id, br.name AS branch_name, b.product_id,
       p.name AS product_name, p.sku,
       COUNT(*) AS batch_count,
       SUM(b.quantity_remaining) AS quantity,
       SUM(b.quantity_remaining * b.buying_price) AS cost_value,
       SUM(b.quantity_remaining * b.selling_price) AS potential_sales_value,
       MIN(b.expiry_date) AS earliest_expiry
FROM public.stock_batches b
JOIN public.branches br
  ON br.id = b.branch_id AND br.business_id = b.business_id
JOIN public.products p
  ON p.id = b.product_id AND p.business_id = b.business_id
WHERE b.business_id = :business_id
  AND b.quantity_remaining > 0{where}
GROUP BY b.branch_id, br.name, b.product_id, p.name, p.sku
ORDER BY br.name, p.name
"""


def profitability(branch=False, date_from=False, date_to=False):
    where = ""
    if branch:
        where += " AND s.branch_id = :branch_id"
    if date_from:
        where += " AND s.sold_at >= :date_from"
    if date_to:
        where += " AND s.sold_at < :date_to"

    return f"""
SELECT s.branch_id, br.name AS branch_name, i.product_id,
       p.name AS product_name, a.batch_id, b.batch_number,
       SUM(a.quantity) AS quantity_sold,
       SUM(a.quantity * a.unit_price) AS revenue,
       SUM(a.quantity * a.unit_cost) AS cost,
       SUM(a.quantity * (a.unit_price - a.unit_cost)) AS gross_profit
FROM public.sale_item_batch_allocations a
JOIN public.pos_sale_items i
  ON i.id = a.sale_item_id AND i.business_id = a.business_id
JOIN public.pos_sales s
  ON s.id = i.sale_id AND s.business_id = i.business_id
JOIN public.branches br
  ON br.id = s.branch_id AND br.business_id = s.business_id
JOIN public.products p
  ON p.id = i.product_id AND p.business_id = i.business_id
JOIN public.stock_batches b
  ON b.id = a.batch_id AND b.business_id = a.business_id
WHERE a.business_id = :business_id
  AND a.reversed_at IS NULL
  AND s.status <> 'voided'{where}
GROUP BY s.branch_id, br.name, i.product_id, p.name, a.batch_id,
         b.batch_number
ORDER BY gross_profit DESC
"""


# Price a cashier should charge right now (selling price only, no cost).
NEXT_PRICE = """
SELECT n.batch_id, n.selling_price, n.quantity_remaining, n.expiry_date
FROM public.next_batch_for_sale(
    :business_id, :branch_id, :product_id
) n
"""


# ============================================================
# TRANSFERS
# ============================================================

def transfer_list(branch=False):
    where = (
        " AND (t.from_branch_id = :branch_id OR t.to_branch_id = :branch_id)"
        if branch else ""
    )
    rows = f"""
SELECT t.id, t.reference, t.status,
       t.from_branch_id, fb.name AS from_branch_name,
       t.to_branch_id, tb.name AS to_branch_name,
       t.initiated_by, t.initiated_at, t.completed_at, t.notes,
       COALESCE(SUM(ti.quantity), 0) AS total_quantity,
       COUNT(DISTINCT ti.product_id) AS product_count,
       string_agg(DISTINCT p.name, ', ' ORDER BY p.name) AS product_names
FROM public.stock_transfers t
JOIN public.branches fb
  ON fb.id = t.from_branch_id AND fb.business_id = t.business_id
JOIN public.branches tb
  ON tb.id = t.to_branch_id AND tb.business_id = t.business_id
LEFT JOIN public.stock_transfer_items ti
  ON ti.transfer_id = t.id AND ti.business_id = t.business_id
LEFT JOIN public.products p
  ON p.id = ti.product_id AND p.business_id = t.business_id
WHERE t.business_id = :business_id{where}
GROUP BY t.id, fb.name, tb.name
ORDER BY t.initiated_at DESC, t.id DESC
LIMIT :limit OFFSET :offset
"""
    count = f"""
SELECT COUNT(*) AS total
FROM public.stock_transfers t
WHERE t.business_id = :business_id{where}
"""
    return rows, count


TRANSFER_DETAIL = """
SELECT t.id, t.reference, t.status,
       t.from_branch_id, fb.name AS from_branch_name,
       t.to_branch_id, tb.name AS to_branch_name,
       t.initiated_by, t.completed_by, t.initiated_at,
       t.completed_at, t.notes
FROM public.stock_transfers t
JOIN public.branches fb
  ON fb.id = t.from_branch_id AND fb.business_id = t.business_id
JOIN public.branches tb
  ON tb.id = t.to_branch_id AND tb.business_id = t.business_id
WHERE t.business_id = :business_id AND t.id = :transfer_id
"""

TRANSFER_ITEMS = """
SELECT ti.id, ti.product_id, p.name AS product_name, ti.quantity,
       sb.batch_number AS source_batch_number,
       db.batch_number AS destination_batch_number,
       sb.buying_price, sb.selling_price, sb.expiry_date
FROM public.stock_transfer_items ti
JOIN public.products p
  ON p.id = ti.product_id AND p.business_id = ti.business_id
JOIN public.stock_batches sb
  ON sb.id = ti.source_batch_id AND sb.business_id = ti.business_id
LEFT JOIN public.stock_batches db
  ON db.id = ti.destination_batch_id AND db.business_id = ti.business_id
WHERE ti.business_id = :business_id AND ti.transfer_id = :transfer_id
ORDER BY p.name, sb.batch_number
"""
