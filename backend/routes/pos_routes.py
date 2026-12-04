"""Supabase-authenticated POS endpoints backed by immutable inventory batches."""
import json
import logging
import uuid
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation

from flask import Blueprint, jsonify, request, g
from sqlalchemy import text

from extensions import db
from auth import business_permission_required, accessible_branch_ids

pos_bp = Blueprint("pos_bp", __name__)
logger = logging.getLogger("myduka.pos")


def _json_safe(value):
    if isinstance(value, dict):
        return {key: _json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_safe(item) for item in value]
    if isinstance(value, (Decimal,)):
        return str(value)
    if isinstance(value, (uuid.UUID,)):
        return str(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    return value


def _error(message, status=400):
    return jsonify({"status": "error", "message": message}), status


def _uuid(value):
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError, AttributeError):
        return None


def _decimal(value, places=3):
    if isinstance(value, bool) or value is None or value == "":
        return None
    try:
        number = Decimal(str(value))
        if not number.is_finite() or number <= 0:
            return None
        if number.as_tuple().exponent < -places:
            return None
        return number
    except (InvalidOperation, ValueError, TypeError):
        return None


def _check_business(business_id):
    if str(business_id) != str(g.business_id):
        return _error("Business access denied.", 403)
    return None


def _check_branch(branch_id):
    scope = accessible_branch_ids()
    if scope is not None and branch_id not in scope:
        return _error("You do not have access to this branch.", 403)
    return None


def _branch_exists(business_id, branch_id):
    row = db.session.execute(
        text("""
            SELECT id, name, is_active
            FROM public.branches
            WHERE id = :branch_id AND business_id = :business_id
        """),
        {"branch_id": branch_id, "business_id": business_id},
    ).mappings().first()
    return row


def _load_sale(business_id, sale_id):
    header = db.session.execute(
        text("""
            SELECT
                s.id, s.business_id, s.branch_id, s.cashier_id,
                s.sale_number, s.status, s.subtotal, s.discount_amount,
                s.tax_amount, s.total_amount, s.amount_paid,
                s.change_amount, s.notes, s.sold_at, s.voided_at,
                s.voided_by, s.void_reason, b.name AS branch_name,
                p.full_name AS cashier_name
            FROM public.pos_sales s
            JOIN public.branches b
              ON b.id = s.branch_id AND b.business_id = s.business_id
            LEFT JOIN public.profiles p ON p.id = s.cashier_id
            WHERE s.business_id = :business_id AND s.id = :sale_id
        """),
        {"business_id": business_id, "sale_id": sale_id},
    ).mappings().first()

    if not header:
        return None

    items = db.session.execute(
        text("""
            SELECT
                i.id, i.product_id, i.product_name, i.product_sku,
                i.quantity, i.unit, i.unit_price, i.buying_price,
                i.discount_amount, i.line_total, i.is_portion_sale,
                COALESCE(
                    json_agg(
                        json_build_object(
                            'batch_id', a.batch_id,
                            'batch_number', sb.batch_number,
                            'quantity', a.quantity,
                            'unit_cost', a.unit_cost,
                            'unit_price', a.unit_price
                        )
                    ) FILTER (WHERE a.id IS NOT NULL),
                    '[]'::json
                ) AS allocations
            FROM public.pos_sale_items i
            LEFT JOIN public.sale_item_batch_allocations a
              ON a.sale_item_id = i.id AND a.business_id = i.business_id
            LEFT JOIN public.stock_batches sb
              ON sb.id = a.batch_id AND sb.business_id = a.business_id
            WHERE i.business_id = :business_id AND i.sale_id = :sale_id
            GROUP BY i.id
            ORDER BY i.created_at, i.id
        """),
        {"business_id": business_id, "sale_id": sale_id},
    ).mappings().all()

    payments = db.session.execute(
        text("""
            SELECT id, payment_method, amount, transaction_reference,
                   notes, paid_at
            FROM public.pos_sale_payments
            WHERE business_id = :business_id AND sale_id = :sale_id
            ORDER BY paid_at, id
        """),
        {"business_id": business_id, "sale_id": sale_id},
    ).mappings().all()

    result = dict(header)
    result["items"] = []
    for item in items:
        line = dict(item)
        line["name"] = line["product_name"]
        line["price"] = line["unit_price"]
        line["subtotal"] = line["line_total"]
        line["sale_quantity"] = line["quantity"]
        line["selling_unit"] = "unit"
        result["items"].append(line)
    result["payments"] = [dict(payment) for payment in payments]
    result["total"] = result["total_amount"]
    result["created_at"] = result["sold_at"]
    result["payment_method"] = (
        result["payments"][0]["payment_method"] if result["payments"] else None
    )
    result["payment_status"] = (
        "voided" if result["status"] == "voided"
        else "paid" if Decimal(str(result["amount_paid"] or 0)) >= Decimal(str(result["total_amount"] or 0))
        else "pending"
    )
    return result


def _sale_summary_rows(business_id, branch_id=None, cashier_id=None,
                       date_from=None, date_to=None, limit=50, offset=0,
                       branch_ids=None):
    filters = ["s.business_id = :business_id"]
    params = {
        "business_id": business_id,
        "limit": limit,
        "offset": offset,
    }
    if branch_id:
        filters.append("s.branch_id = :branch_id")
        params["branch_id"] = branch_id
    if cashier_id:
        filters.append("s.cashier_id = :cashier_id")
        params["cashier_id"] = cashier_id
    if branch_ids is not None:
        filters.append("s.branch_id = ANY(CAST(:branch_ids AS uuid[]))")
        params["branch_ids"] = list(branch_ids)
    if date_from:
        filters.append("s.sold_at >= :date_from")
        params["date_from"] = date_from
    if date_to:
        filters.append("s.sold_at < :date_to")
        params["date_to"] = date_to

    where = " AND ".join(filters)
    rows = db.session.execute(
        text(f"""
            SELECT
                s.id, s.sale_number, s.status, s.subtotal,
                s.discount_amount, s.tax_amount, s.total_amount,
                s.amount_paid, s.change_amount, s.sold_at,
                s.branch_id, b.name AS branch_name,
                s.cashier_id, p.full_name AS cashier_name,
                COUNT(i.id) AS item_count,
                COALESCE(SUM(i.quantity), 0) AS total_quantity
            FROM public.pos_sales s
            JOIN public.branches b
              ON b.id = s.branch_id AND b.business_id = s.business_id
            LEFT JOIN public.profiles p ON p.id = s.cashier_id
            LEFT JOIN public.pos_sale_items i
              ON i.sale_id = s.id AND i.business_id = s.business_id
            WHERE {where}
            GROUP BY s.id, b.name, p.full_name
            ORDER BY s.sold_at DESC, s.id DESC
            LIMIT :limit OFFSET :offset
        """),
        params,
    ).mappings().all()

    total = db.session.execute(
        text(f"""
            SELECT COUNT(*) AS total
            FROM public.pos_sales s
            WHERE {where}
        """),
        {key: value for key, value in params.items() if key not in ("limit", "offset")},
    ).mappings().first()["total"]

    return [dict(row) for row in rows], int(total)


@pos_bp.route(
    "/api/businesses/<uuid:business_id>/pos/stock",
    methods=["GET"]
)
@business_permission_required("inventory.view")
def list_cashier_branch_stock(business_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    branch_id = _uuid(request.args.get("branch_id"))
    if not branch_id:
        return _error("A valid branch_id is required.")

    denied = _check_branch(branch_id)
    if denied:
        return denied

    branch = _branch_exists(business_id, branch_id)
    if not branch or not branch["is_active"]:
        return _error("Branch not found or inactive.", 404)

    rows = db.session.execute(
        text("""
            SELECT
                s.product_id,
                p.name AS product_name,
                s.branch_id,
                b.name AS branch_name,
                s.quantity,
                s.reorder_level,
                s.updated_at
            FROM public.branch_product_stock s
            JOIN public.products p
              ON p.id = s.product_id AND p.business_id = s.business_id
            JOIN public.branches b
              ON b.id = s.branch_id AND b.business_id = s.business_id
            WHERE s.business_id = :business_id
              AND s.branch_id = :branch_id
              AND p.is_active IS TRUE
            ORDER BY p.name ASC
        """),
        {"business_id": business_id, "branch_id": branch_id},
    ).mappings().all()

    return jsonify({
        "status": "success",
        "stock": _json_safe([dict(row) for row in rows]),
        "branch": {"id": str(branch_id), "name": branch["name"]},
        "total": len(rows),
    }), 200


@pos_bp.route(
    "/api/businesses/<uuid:business_id>/pos/products",
    methods=["GET"]
)
@business_permission_required("products.view", "inventory.view", "sales.create")
def list_pos_products(business_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    branch_id = _uuid(request.args.get("branch_id"))
    if not branch_id:
        return _error("A valid branch_id is required.")

    denied = _check_branch(branch_id)
    if denied:
        return denied

    branch = _branch_exists(business_id, branch_id)
    if not branch or not branch["is_active"]:
        return _error("Branch not found or inactive.", 404)

    rows = db.session.execute(
        text("""
            SELECT
                p.id, p.name, p.sku, p.barcode, p.description, p.image_url,
                p.unit, p.price AS catalogue_price, p.buying_price,
                p.allow_portion_sales, p.portions_per_unit, p.portion_price,
                p.category_id, c.name AS category,
                COALESCE(st.quantity, 0) AS branch_stock,
                nb.batch_id, nb.selling_price AS next_batch_selling_price,
                nb.buying_price AS next_batch_buying_price,
                COALESCE(nb.quantity_remaining, 0) AS batch_quantity_remaining,
                nb.expiry_date
            FROM public.products p
            LEFT JOIN public.categories c
              ON c.id = p.category_id AND c.business_id = p.business_id
            LEFT JOIN public.branch_product_stock st
              ON st.product_id = p.id
             AND st.business_id = p.business_id
             AND st.branch_id = :branch_id
            LEFT JOIN LATERAL public.next_batch_for_sale(
                p.business_id, :branch_id, p.id
            ) nb ON TRUE
            WHERE p.business_id = :business_id
              AND p.is_active IS TRUE
            ORDER BY p.name ASC
        """),
        {"business_id": business_id, "branch_id": branch_id},
    ).mappings().all()

    products = []
    for row in rows:
        item = dict(row)
        next_price = item.get("next_batch_selling_price")
        item["price"] = next_price if next_price is not None else item["catalogue_price"]
        item["selling_price"] = item["price"]
        item["catalogue_stock_quantity"] = item["branch_stock"]
        # Only the next-priced batch is sellable at the displayed price.
        item["branch_stock"] = item["batch_quantity_remaining"]
        item["stock"] = item["batch_quantity_remaining"]
        item["has_sellable_batch"] = item["batch_id"] is not None
        # Batch-level portion prices are not stored in stock_batches.
        # Hide portion selling until the batch schema supports it safely.
        item["catalogue_allows_portions"] = bool(item.get("allow_portion_sales"))
        item["allow_portion_sales"] = False
        products.append(item)

    return jsonify({
        "status": "success",
        "products": _json_safe(products),
        "branch": {"id": str(branch_id), "name": branch["name"]},
        "total": len(products),
    }), 200


@pos_bp.route(
    "/api/businesses/<uuid:business_id>/pos/sales",
    methods=["POST"]
)
@business_permission_required("sales.create", "products.view", "inventory.view")
def create_pos_sale(business_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return _error("A valid sale payload is required.")

    branch_id = _uuid(data.get("branch_id"))
    if not branch_id:
        return _error("A valid branch_id is required.")

    denied = _check_branch(branch_id)
    if denied:
        return denied

    branch = _branch_exists(business_id, branch_id)
    if not branch or not branch["is_active"]:
        return _error("Branch not found or inactive.", 404)

    # Cash or M-Pesa. M-Pesa here is record-keeping: the shop received the money
    # on its own till or phone and notes the M-Pesa code if it wants to.
    payment_method = str(data.get("payment_method") or "cash").strip().lower()
    if payment_method not in ("cash", "mpesa"):
        return _error("Payment method must be cash or mpesa.", 400)

    payment_reference = str(data.get("payment_reference") or "").strip().upper()
    if len(payment_reference) > 40:
        return _error("The M-Pesa code is too long.", 400)
    if payment_method != "mpesa":
        payment_reference = ""

    items = data.get("items")
    if not isinstance(items, list) or not items or len(items) > 100:
        return _error("Add between 1 and 100 sale items.")

    parsed_items = []
    seen_products = set()
    subtotal = Decimal("0.00")

    indexed_items = list(enumerate(items, start=1))
    indexed_items.sort(
        key=lambda pair: str(_uuid(pair[1].get("product_id")) or "")
        if isinstance(pair[1], dict)
        else ""
    )

    for index, item in indexed_items:
        if not isinstance(item, dict):
            return _error(f"Sale item {index} is invalid.")

        product_id = _uuid(item.get("product_id"))
        quantity = _decimal(item.get("quantity"), places=3)
        selling_unit = str(item.get("selling_unit") or "unit").strip().lower()

        if not product_id or quantity is None:
            return _error(f"Sale item {index} needs a valid product and quantity.")

        if selling_unit != "unit" or item.get("is_portion_sale") is True:
            return _error(
                "Portion sales are temporarily disabled because batch-specific "
                "portion prices are not stored yet. Sell whole stock units."
            )

        if product_id in seen_products:
            return _error(
                "Add each product only once per sale. Split a product across "
                "separate sales if its next batch has a different selling price."
            )
        seen_products.add(product_id)

        product = db.session.execute(
            text("""
                SELECT p.id, p.name, p.sku, p.unit, p.is_active
                FROM public.products p
                WHERE p.id = :product_id
                  AND p.business_id = :business_id
            """),
            {"business_id": business_id, "product_id": product_id},
        ).mappings().first()

        if not product or not product["is_active"]:
            return _error(f"Sale item {index}: product not found or inactive.", 404)

        # Serialize stock changes for this product/branch before selecting
        # the price-bearing batch. Receipts, transfers and other sales all
        # update this same branch_product_stock row.
        stock_lock = db.session.execute(
            text("""
                SELECT quantity
                FROM public.branch_product_stock
                WHERE business_id = :business_id
                  AND branch_id = :branch_id
                  AND product_id = :product_id
                FOR UPDATE
            """),
            {
                "business_id": business_id,
                "branch_id": branch_id,
                "product_id": product_id,
            },
        ).first()
        if not stock_lock:
            return _error(
                f"No branch stock record exists for {product['name']}.",
                409
            )

        branch_stock_quantity = Decimal(str(stock_lock[0] or 0))
        if quantity > branch_stock_quantity:
            return _error(
                f"Branch stock for {product['name']} is only "
                f"{branch_stock_quantity} units. Refresh the POS and try again.",
                409
            )

        batch = db.session.execute(
            text("""
                SELECT b.id, b.selling_price, b.quantity_remaining
                FROM public.stock_batches b
                WHERE b.business_id = :business_id
                  AND b.branch_id = :branch_id
                  AND b.product_id = :product_id
                  AND b.quantity_remaining > 0
                ORDER BY
                  (CASE WHEN public.inventory_policy(:business_id) = 'fefo'
                        THEN b.expiry_date END) ASC NULLS LAST,
                  b.received_at ASC,
                  b.id ASC
                LIMIT 1
                FOR UPDATE
            """),
            {
                "business_id": business_id,
                "branch_id": branch_id,
                "product_id": product_id,
            },
        ).mappings().first()

        if not batch:
            return _error(
                f"No sellable batch is available for {product['name']}. "
                "Receive stock before selling this product.",
                409
            )

        batch_available = Decimal(str(batch["quantity_remaining"] or 0))
        if quantity > batch_available:
            return _error(
                f"{product['name']} has {batch_available} units remaining "
                "in the next-priced batch. Sell no more than that quantity "
                "at this price, then start another sale for the next batch.",
                409
            )

        unit_price = Decimal(str(batch["selling_price"] or 0))
        if unit_price <= 0:
            return _error(
                f"{product['name']} has no valid selling price on its next batch.",
                409
            )

        line_total = (quantity * unit_price).quantize(Decimal("0.01"))
        subtotal += line_total
        parsed_items.append({
            "product_id": product_id,
            "product_name": product["name"],
            "product_sku": product["sku"],
            "quantity": quantity,
            "unit": product["unit"] or "piece",
            "unit_price": unit_price,
            "line_total": line_total,
        })

    if subtotal <= 0:
        return _error("The sale total must be greater than zero.")

    cash_received = data.get("cash_received", data.get("amount_paid", subtotal))
    try:
        cash_received = Decimal(str(cash_received)).quantize(Decimal("0.01"))
        if not cash_received.is_finite() or cash_received < subtotal:
            return _error("Cash received must be at least the sale total.")
    except (InvalidOperation, ValueError, TypeError):
        return _error("Enter a valid cash received amount.")

    cashier_id = g.current_user_id
    if not cashier_id:
        return _error("Authenticated cashier could not be identified.", 401)

    try:
        # Owner and admin roles can operate across the business. The composite
        # POS FK still requires a branch_staff row, so create the technical
        # assignment transactionally for these unscoped roles.
        if str(g.business_role).lower() in ("owner", "admin"):
            db.session.execute(
                text("""
                    INSERT INTO public.branch_staff (
                        business_id, branch_id, user_id, is_active
                    )
                    VALUES (
                        :business_id, :branch_id, :user_id, TRUE
                    )
                    ON CONFLICT (business_id, branch_id, user_id)
                    DO UPDATE SET is_active = TRUE
                """),
                {
                    "business_id": business_id,
                    "branch_id": branch_id,
                    "user_id": cashier_id,
                },
            )
        else:
            assignment = db.session.execute(
                text("""
                    SELECT 1
                    FROM public.branch_staff
                    WHERE business_id = :business_id
                      AND branch_id = :branch_id
                      AND user_id = :user_id
                      AND is_active IS TRUE
                """),
                {
                    "business_id": business_id,
                    "branch_id": branch_id,
                    "user_id": cashier_id,
                },
            ).first()
            if not assignment:
                return _error("You are not assigned to this branch.", 403)

        settings = db.session.execute(
            text("""
                SELECT settings #>> '{pos,receiptPrefix}' AS receipt_prefix
                FROM public.business_settings
                WHERE business_id = :business_id
            """),
            {"business_id": business_id},
        ).mappings().first()
        prefix = (settings or {}).get("receipt_prefix") or "POS"
        sale_number = (
            str(prefix).strip().upper()[:12]
            + "-"
            + datetime.now(timezone.utc).strftime("%y%m%d%H%M%S")
            + "-"
            + uuid.uuid4().hex[:6].upper()
        )

        sale_id = uuid.uuid4()
        db.session.execute(
            text("""
                INSERT INTO public.pos_sales (
                    id, business_id, branch_id, cashier_id, sale_number,
                    status, subtotal, discount_amount, tax_amount,
                    total_amount, amount_paid, change_amount, notes, sold_at
                )
                VALUES (
                    :id, :business_id, :branch_id, :cashier_id, :sale_number,
                    'completed', :subtotal, 0, 0, :total_amount,
                    :amount_paid, :change_amount, :notes, NOW()
                )
            """),
            {
                "id": sale_id,
                "business_id": business_id,
                "branch_id": branch_id,
                "cashier_id": cashier_id,
                "sale_number": sale_number,
                "subtotal": subtotal,
                "total_amount": subtotal,
                "amount_paid": subtotal,
                "change_amount": cash_received - subtotal,
                "notes": str(data.get("notes") or "").strip()[:1000] or None,
            },
        )

        for item in parsed_items:
            sale_item_id = uuid.uuid4()
            db.session.execute(
                text("""
                    INSERT INTO public.pos_sale_items (
                        id, business_id, sale_id, product_id,
                        product_name, product_sku, quantity, unit,
                        unit_price, buying_price, discount_amount,
                        line_total, is_portion_sale
                    )
                    VALUES (
                        :id, :business_id, :sale_id, :product_id,
                        :product_name, :product_sku, :quantity, :unit,
                        :unit_price, 0, 0, :line_total, FALSE
                    )
                """),
                {
                    "id": sale_item_id,
                    "business_id": business_id,
                    "sale_id": sale_id,
                    **item,
                },
            )

            db.session.execute(
                text("""
                    SELECT public.allocate_sale_stock(
                        :business_id, :sale_item_id, :user_id, NULL
                    )
                """),
                {
                    "business_id": business_id,
                    "sale_item_id": sale_item_id,
                    "user_id": cashier_id,
                },
            )

        payment_id = uuid.uuid4()
        db.session.execute(
            text("""
                INSERT INTO public.pos_sale_payments (
                    id, business_id, sale_id, payment_method, amount,
                    transaction_reference, notes, paid_at
                )
                VALUES (
                    :id, :business_id, :sale_id, :method, :amount,
                    :reference, :notes, NOW()
                )
            """),
            {
                "id": payment_id,
                "business_id": business_id,
                "sale_id": sale_id,
                "amount": subtotal,
                "method": payment_method,
                "reference": payment_reference or None,
                "notes": "M-Pesa payment" if payment_method == "mpesa" else "Cash payment",
            },
        )

        sale = _load_sale(business_id, sale_id)
        sale_payload = _json_safe(sale)
        db.session.commit()
        return jsonify({
            "status": "success",
            "message": "Sale completed successfully.",
            "sale": sale_payload,
        }), 201

    except Exception as exc:
        db.session.rollback()
        logger.exception("POS sale failed for business %s.", business_id)
        message = str(exc)
        if any(
            marker in message.lower()
            for marker in ("insufficient", "batch stock", "no stock record", "branch stock")
        ):
            # Do not echo raw database error text to the client.
            return _error(
                "Stock changed while completing this sale. Refresh the POS "
                "and try again. No stock was deducted.",
                409
            )
        return _error("Unable to complete the sale. No stock was deducted.", 500)
    finally:
        db.session.remove()


@pos_bp.route(
    "/api/businesses/<uuid:business_id>/pos/my-sales",
    methods=["GET"]
)
@business_permission_required("sales.create")
def list_my_pos_sales(business_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    branch_id = _uuid(request.args.get("branch_id"))
    if branch_id:
        denied = _check_branch(branch_id)
        if denied:
            return denied

    limit = min(max(request.args.get("limit", 50, type=int), 1), 200)
    offset = max(request.args.get("offset", 0, type=int), 0)
    date_from = request.args.get("date_from")
    date_to = request.args.get("date_to")

    scope = accessible_branch_ids()
    rows, total = _sale_summary_rows(
        business_id, branch_id, g.current_user_id,
        date_from, date_to, limit, offset,
        branch_ids=scope
    )
    sales = [_load_sale(business_id, row["id"]) for row in rows]

    return jsonify({
        "status": "success",
        "sales": _json_safe(sales),
        "total": total,
        "limit": limit,
        "offset": offset,
    }), 200


@pos_bp.route(
    "/api/businesses/<uuid:business_id>/pos/sales",
    methods=["GET"]
)
@business_permission_required("sales.view")
def list_pos_sales(business_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    branch_id = _uuid(request.args.get("branch_id"))
    if branch_id:
        denied = _check_branch(branch_id)
        if denied:
            return denied

    limit = min(max(request.args.get("limit", 50, type=int), 1), 200)
    offset = max(request.args.get("offset", 0, type=int), 0)
    date_from = request.args.get("date_from")
    date_to = request.args.get("date_to")

    scope = accessible_branch_ids()
    if scope is not None and branch_id is None:
        rows, total = _sale_summary_rows(
            business_id, None, None, date_from, date_to, limit, offset,
            branch_ids=scope
        )
    else:
        rows, total = _sale_summary_rows(
            business_id, branch_id, None, date_from, date_to, limit, offset
        )
    sales = [_load_sale(business_id, row["id"]) for row in rows]

    return jsonify({
        "status": "success",
        "sales": _json_safe(sales),
        "total": total,
        "limit": limit,
        "offset": offset,
    }), 200


@pos_bp.route(
    "/api/businesses/<uuid:business_id>/pos/sales/<uuid:sale_id>",
    methods=["GET"]
)
@business_permission_required("sales.view")
def get_pos_sale(business_id, sale_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    sale = _load_sale(business_id, sale_id)

    if not sale:
        return _error("Sale not found.", 404)

    denied = _check_branch(sale["branch_id"])
    if denied:
        return denied

    return jsonify({"status": "success", "sale": _json_safe(sale)}), 200


@pos_bp.route(
    "/api/businesses/<uuid:business_id>/pos/my-sales/<uuid:sale_id>",
    methods=["GET"]
)
@business_permission_required("sales.create")
def get_my_pos_sale(business_id, sale_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    sale = _load_sale(business_id, sale_id)
    if not sale:
        return _error("Sale not found.", 404)
    if str(sale["cashier_id"]) != str(g.current_user_id):
        return _error("Sale not found.", 404)

    denied = _check_branch(sale["branch_id"])
    if denied:
        return denied

    return jsonify({"status": "success", "sale": _json_safe(sale)}), 200


@pos_bp.route(
    "/api/businesses/<uuid:business_id>/pos/sales/<uuid:sale_id>/void",
    methods=["POST"]
)
@business_permission_required("sales.void")
def void_pos_sale(business_id, sale_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    data = request.get_json(silent=True) or {}
    reason = str(data.get("reason") or "").strip()
    if not reason:
        return _error("A reason is required to void a sale.")

    try:
        db.session.execute(
            text("""
                SELECT id
                FROM public.pos_sales
                WHERE business_id = :business_id AND id = :sale_id
                FOR UPDATE
            """),
            {"business_id": business_id, "sale_id": sale_id},
        )
        sale = _load_sale(business_id, sale_id)
    except Exception:
        db.session.rollback()
        logger.exception("Unable to lock POS sale %s before void.", sale_id)
        return _error("Unable to verify this sale before voiding.", 500)
    if not sale:
        return _error("Sale not found.", 404)

    denied = _check_branch(sale["branch_id"])
    if denied:
        return denied

    if sale["status"] != "completed":
        return _error("Only completed sales can be voided.", 409)

    allocation_check = db.session.execute(
        text("""
            SELECT
                COUNT(*) AS item_count,
                COUNT(*) FILTER (
                    WHERE COALESCE(a.allocated_quantity, 0) < i.quantity
                ) AS unallocated_items
            FROM public.pos_sale_items i
            LEFT JOIN LATERAL (
                SELECT SUM(a.quantity) AS allocated_quantity
                FROM public.sale_item_batch_allocations a
                WHERE a.business_id = i.business_id
                  AND a.sale_item_id = i.id
                  AND a.reversed_at IS NULL
            ) a ON TRUE
            WHERE i.business_id = :business_id
              AND i.sale_id = :sale_id
        """),
        {"business_id": business_id, "sale_id": sale_id},
    ).mappings().first()

    if (
        not allocation_check
        or int(allocation_check["item_count"] or 0) == 0
        or int(allocation_check["unallocated_items"] or 0) > 0
    ):
        db.session.rollback()
        return _error(
            "This sale does not have complete active batch allocations. "
            "It cannot be safely voided automatically; reconcile its stock first.",
            409,
        )

    try:
        db.session.execute(
            text("""
                SELECT public.reverse_sale_allocations(
                    :business_id, :sale_id, :user_id
                )
            """),
            {
                "business_id": business_id,
                "sale_id": sale_id,
                "user_id": g.current_user_id,
            },
        )

        db.session.execute(
            text("""
                UPDATE public.pos_sales
                SET status = 'voided',
                    voided_at = NOW(),
                    voided_by = :user_id,
                    void_reason = :reason
                WHERE business_id = :business_id
                  AND id = :sale_id
                  AND status = 'completed'
            """),
            {
                "business_id": business_id,
                "sale_id": sale_id,
                "user_id": g.current_user_id,
                "reason": reason[:1000],
            },
        )

        db.session.execute(
            text("""
                INSERT INTO public.business_audit_logs (
                    business_id, user_id, action, entity_type,
                    entity_id, old_values, new_values
                )
                VALUES (
                    :business_id, :user_id, 'pos.sale.voided',
                    'pos_sale', :sale_id,
                    CAST(:old_values AS jsonb),
                    CAST(:new_values AS jsonb)
                )
            """),
            {
                "business_id": business_id,
                "user_id": g.current_user_id,
                "sale_id": sale_id,
                "old_values": '{"status":"completed"}',
                "new_values": json.dumps({"status": "voided", "reason": reason[:1000]}),
            },
        )

        updated = _load_sale(business_id, sale_id)
        updated_payload = _json_safe(updated)
        db.session.commit()
        return jsonify({
            "status": "success",
            "message": "Sale voided and original batch stock restored.",
            "sale": updated_payload,
        }), 200

    except Exception:
        db.session.rollback()
        logger.exception("POS sale void failed for %s.", sale_id)
        return _error("Unable to void this sale. No partial reversal was committed.", 500)
    finally:
        db.session.remove()
