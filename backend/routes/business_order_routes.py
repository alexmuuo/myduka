"""Business-scoped online order API.

Reads (list, detail) need orders.view. Fulfilment actions need orders.manage
and are inventory-safe: every one runs a database function that changes the
order, its stock reservations or batch allocations, stock levels and the
status history in a single transaction (see 0007_online_order_fulfilment.sql).
"""
import logging
import re
import uuid
from datetime import date, datetime
from decimal import Decimal

from flask import Blueprint, g, jsonify, request
from sqlalchemy import text

from auth import accessible_branch_ids, business_permission_required
from courier import parse_courier
from extensions import db

business_order_bp = Blueprint("business_order_bp", __name__)
logger = logging.getLogger("myduka.orders")


def _json_safe(value):
    if isinstance(value, dict):
        return {key: _json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_safe(item) for item in value]
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    return value


def _error(message, status=400):
    return jsonify({"status": "error", "message": message}), status


def _check_business(business_id):
    if str(business_id) != str(g.business_id):
        return _error("Business access denied.", 403)
    return None


def _check_branch(branch_id):
    scope = accessible_branch_ids()
    if scope is not None and branch_id not in scope:
        return _error("You do not have access to this branch.", 403)
    return None


def _load_order(business_id, order_id):
    header = db.session.execute(
        text("""
            SELECT
                o.id, o.business_id, o.branch_id, b.name AS branch_name,
                o.customer_id, o.address_id, o.order_number,
                o.order_status, o.payment_status, o.fulfillment_type,
                o.subtotal, o.discount_amount, o.delivery_fee,
                o.tax_amount, o.total_amount, o.amount_paid,
                o.customer_name, o.customer_phone, o.customer_email,
                o.delivery_address, o.delivery_city, o.delivery_county,
                o.delivery_instructions, o.customer_notes, o.internal_notes,
                o.placed_at, o.confirmed_at, o.delivered_at, o.cancelled_at,
                o.created_at, o.updated_at,
                o.delivery_person_name, o.delivery_person_phone,
                COALESCE(pay.payment_method, '') AS payment_method
            FROM public.online_orders o
            JOIN public.branches b
              ON b.id = o.branch_id AND b.business_id = o.business_id
            LEFT JOIN LATERAL (
                SELECT STRING_AGG(DISTINCT payment_method, ', ' ORDER BY payment_method)
                    AS payment_method
                FROM public.online_order_payments p
                WHERE p.business_id = o.business_id AND p.order_id = o.id
            ) pay ON TRUE
            WHERE o.business_id = :business_id AND o.id = :order_id
        """),
        {"business_id": business_id, "order_id": order_id},
    ).mappings().first()

    if not header:
        return None

    items = db.session.execute(
        text("""
            SELECT
                id, product_id, product_name, product_sku, quantity,
                unit, unit_price, buying_price, discount_amount, line_total,
                is_portion_sale
            FROM public.online_order_items
            WHERE business_id = :business_id AND order_id = :order_id
            ORDER BY created_at, id
        """),
        {"business_id": business_id, "order_id": order_id},
    ).mappings().all()

    payments = db.session.execute(
        text("""
            SELECT
                id, payment_method, amount, transaction_reference,
                payment_status, payment_provider, paid_at, created_at
            FROM public.online_order_payments
            WHERE business_id = :business_id AND order_id = :order_id
            ORDER BY created_at, id
        """),
        {"business_id": business_id, "order_id": order_id},
    ).mappings().all()

    history = db.session.execute(
        text("""
            SELECT
                h.id, h.previous_status, h.new_status, h.notes,
                h.changed_by, p.full_name AS changed_by_name, h.created_at
            FROM public.order_status_history h
            LEFT JOIN public.profiles p ON p.id = h.changed_by
            WHERE h.business_id = :business_id AND h.order_id = :order_id
            ORDER BY h.created_at ASC, h.id ASC
        """),
        {"business_id": business_id, "order_id": order_id},
    ).mappings().all()

    result = dict(header)
    result["items"] = [dict(item) for item in items]
    result["payments"] = [dict(payment) for payment in payments]
    result["status_history"] = [dict(entry) for entry in history]
    result["item_count"] = len(items)
    result["discount"] = result["discount_amount"]
    result["tax"] = result["tax_amount"]
    result["delivery_method"] = result["fulfillment_type"]
    result["created_at"] = result["placed_at"] or result["created_at"]
    result["notes"] = "\n".join(
        value for value in [result.get("customer_notes"), result.get("internal_notes")]
        if value
    )
    return result


@business_order_bp.route(
    "/api/businesses/<uuid:business_id>/orders",
    methods=["GET"]
)
@business_permission_required("orders.view")
def list_business_orders(business_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    branch_id = None
    raw_branch_id = request.args.get("branch_id")
    if raw_branch_id:
        try:
            branch_id = uuid.UUID(str(raw_branch_id))
        except (ValueError, TypeError):
            return _error("A valid branch_id is required.")

        denied = _check_branch(branch_id)
        if denied:
            return denied

    scope = accessible_branch_ids()
    limit = min(max(request.args.get("limit", 200, type=int), 1), 500)
    offset = max(request.args.get("offset", 0, type=int), 0)
    status_filter = str(request.args.get("status") or "").strip().lower()
    payment_filter = str(request.args.get("payment_status") or "").strip().lower()
    search = str(request.args.get("search") or "").strip()
    date_from = request.args.get("date_from")
    date_to = request.args.get("date_to")

    filters = ["o.business_id = :business_id"]
    params = {
        "business_id": business_id,
        "limit": limit,
        "offset": offset,
    }

    if branch_id:
        filters.append("o.branch_id = :branch_id")
        params["branch_id"] = branch_id
    elif scope is not None:
        filters.append("o.branch_id = ANY(CAST(:branch_ids AS uuid[]))")
        params["branch_ids"] = list(scope)

    if status_filter:
        filters.append("LOWER(o.order_status) = :status")
        params["status"] = status_filter
    if payment_filter:
        filters.append("LOWER(o.payment_status) = :payment_status")
        params["payment_status"] = payment_filter
    if date_from:
        filters.append("o.placed_at >= :date_from")
        params["date_from"] = date_from
    if date_to:
        filters.append("o.placed_at < :date_to")
        params["date_to"] = date_to
    if search:
        filters.append("""
            (
                o.order_number ILIKE :search
                OR o.customer_name ILIKE :search
                OR o.customer_phone ILIKE :search
                OR COALESCE(o.customer_email, '') ILIKE :search
                OR COALESCE(o.delivery_address, '') ILIKE :search
            )
        """)
        params["search"] = f"%{search}%"

    where = " AND ".join(filters)
    rows = db.session.execute(
        text(f"""
            SELECT
                o.id, o.order_number, o.order_status, o.payment_status,
                o.fulfillment_type, o.subtotal, o.discount_amount,
                o.delivery_fee, o.tax_amount, o.total_amount, o.amount_paid,
                o.customer_name, o.customer_phone, o.customer_email,
                o.delivery_address, o.delivery_city, o.delivery_county,
                o.placed_at, o.confirmed_at, o.delivered_at, o.cancelled_at,
                o.created_at, o.updated_at, o.branch_id,
                o.delivery_person_name, o.delivery_person_phone,
                b.name AS branch_name,
                COUNT(i.id) AS item_count
            FROM public.online_orders o
            JOIN public.branches b
              ON b.id = o.branch_id AND b.business_id = o.business_id
            LEFT JOIN public.online_order_items i
              ON i.order_id = o.id AND i.business_id = o.business_id
            WHERE {where}
            GROUP BY o.id, b.name
            ORDER BY o.placed_at DESC, o.id DESC
            LIMIT :limit OFFSET :offset
        """),
        params,
    ).mappings().all()

    count_params = {
        key: value for key, value in params.items()
        if key not in ("limit", "offset")
    }
    total = db.session.execute(
        text(f"SELECT COUNT(*) AS total FROM public.online_orders o WHERE {where}"),
        count_params,
    ).mappings().first()["total"]

    return jsonify({
        "status": "success",
        "orders": _json_safe([dict(row) for row in rows]),
        "total": int(total),
        "limit": limit,
        "offset": offset,
    }), 200


# Counts for the Orders badge. :branch_ids is NULL for owners (all branches)
# and the list of branches a manager or cashier may see otherwise.
ORDER_SUMMARY_SQL = """
    SELECT
        COUNT(*) FILTER (WHERE o.order_status = 'pending') AS pending,
        COUNT(*) FILTER (
            WHERE o.order_status IN ('confirmed', 'processing', 'ready', 'dispatched')
        ) AS in_progress,
        MIN(o.placed_at) FILTER (WHERE o.order_status = 'pending') AS oldest_pending
    FROM public.online_orders o
    WHERE o.business_id = :business_id
      AND (
          CAST(:branch_ids AS uuid[]) IS NULL
          OR o.branch_id = ANY(CAST(:branch_ids AS uuid[]))
      )
"""


@business_order_bp.route(
    "/api/businesses/<uuid:business_id>/orders/summary",
    methods=["GET"]
)
@business_permission_required("orders.view")
def business_order_summary(business_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    scope = accessible_branch_ids()
    row = db.session.execute(
        text(ORDER_SUMMARY_SQL),
        {
            "business_id": business_id,
            "branch_ids": None if scope is None else list(scope),
        },
    ).mappings().first()

    return jsonify(_json_safe({
        "status": "success",
        "summary": {
            "pending": row["pending"] or 0,
            "in_progress": row["in_progress"] or 0,
            "oldest_pending": row["oldest_pending"],
        },
    })), 200


@business_order_bp.route(
    "/api/businesses/<uuid:business_id>/orders/<uuid:order_id>",
    methods=["GET"]
)
@business_permission_required("orders.view")
def get_business_order(business_id, order_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    order = _load_order(business_id, order_id)
    if not order:
        return _error("Order not found.", 404)

    denied = _check_branch(order["branch_id"])
    if denied:
        return denied

    return jsonify({
        "status": "success",
        "order": _json_safe(order),
    }), 200


# ---------------------------------------------------------------------------
# Fulfilment actions
# ---------------------------------------------------------------------------

ORDER_ERROR_PATTERN = re.compile(r"ORDER: ([^\n]+)")
ADVANCE_STATUSES = ("processing", "ready", "dispatched", "delivered")
PAYMENT_METHODS = ("cash", "mpesa", "card", "bank", "other")


def order_error_message(exc):
    """The owner-safe text of an 'ORDER: ...' database error, else None."""
    match = ORDER_ERROR_PATTERN.search(str(getattr(exc, "orig", exc)))
    return match.group(1).strip() if match else None


def _short_text(value, maximum):
    """None for missing/blank, False for invalid, else the stripped text."""
    if value is None:
        return None
    if not isinstance(value, str):
        return False
    value = value.strip()
    if len(value) > maximum:
        return False
    return value or None


def _run_order_action(business_id, order_id, sql, params, done_message):
    """Check access, run one fulfilment function, return the updated order."""
    denied = _check_business(business_id)
    if denied:
        return denied

    order = _load_order(business_id, order_id)
    if not order:
        return _error("Order not found.", 404)

    denied = _check_branch(order["branch_id"])
    if denied:
        return denied

    try:
        db.session.execute(
            text(sql),
            {"business_id": business_id, "order_id": order_id,
             "user_id": g.current_user_id, **params},
        )
        updated = _load_order(business_id, order_id)
        db.session.commit()
    except Exception as exc:
        db.session.rollback()
        message = order_error_message(exc)
        if message:
            return _error(message, 409)
        logger.exception("Order action failed for order %s.", order_id)
        return _error("Unable to update the order.", 500)
    finally:
        db.session.remove()

    return jsonify({
        "status": "success",
        "message": done_message,
        "order": _json_safe(updated),
    }), 200


@business_order_bp.route(
    "/api/businesses/<uuid:business_id>/orders/<uuid:order_id>/confirm",
    methods=["POST"]
)
@business_permission_required("orders.manage")
def confirm_business_order(business_id, order_id):
    return _run_order_action(
        business_id, order_id,
        "SELECT public.confirm_online_order(:business_id, :order_id, :user_id)",
        {}, "Order confirmed and stock deducted.",
    )


@business_order_bp.route(
    "/api/businesses/<uuid:business_id>/orders/<uuid:order_id>/status",
    methods=["POST"]
)
@business_permission_required("orders.manage")
def advance_business_order(business_id, order_id):
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return _error("Send the new status.")

    new_status = data.get("status")
    if new_status not in ADVANCE_STATUSES:
        return _error("Status must be one of: " + ", ".join(ADVANCE_STATUSES) + ".")

    note = _short_text(data.get("note"), 300)
    if note is False:
        return _error("The note is too long.")

    return _run_order_action(
        business_id, order_id,
        """SELECT public.advance_online_order(
               :business_id, :order_id, :new_status, :user_id, :note)""",
        {"new_status": new_status, "note": note},
        f"Order marked {new_status}.",
    )


@business_order_bp.route(
    "/api/businesses/<uuid:business_id>/orders/<uuid:order_id>/courier",
    methods=["POST"]
)
@business_permission_required("orders.manage")
def set_order_courier(business_id, order_id):
    """Record (or clear) who is delivering a delivery order."""
    denied = _check_business(business_id)
    if denied:
        return denied

    name, phone, problem = parse_courier(request.get_json(silent=True))
    if problem:
        return _error(problem)

    order = _load_order(business_id, order_id)
    if not order:
        return _error("Order not found.", 404)

    denied = _check_branch(order["branch_id"])
    if denied:
        return denied

    if order["fulfillment_type"] != "delivery":
        return _error("Only delivery orders have a delivery person.")
    if order["order_status"] in ("delivered", "cancelled"):
        return _error("This order is already closed.")

    db.session.execute(
        text("""
            UPDATE public.online_orders
               SET delivery_person_name = :name,
                   delivery_person_phone = :phone,
                   updated_at = NOW()
             WHERE business_id = :business_id AND id = :order_id
        """),
        {"name": name, "phone": phone, "business_id": business_id, "order_id": order_id},
    )
    db.session.commit()

    return jsonify({
        "status": "success",
        "message": "Delivery person saved." if name else "Delivery person cleared.",
        "order": _json_safe(_load_order(business_id, order_id)),
    }), 200


@business_order_bp.route(
    "/api/businesses/<uuid:business_id>/orders/<uuid:order_id>/cancel",
    methods=["POST"]
)
@business_permission_required("orders.manage")
def cancel_business_order(business_id, order_id):
    data = request.get_json(silent=True)
    data = data if isinstance(data, dict) else {}

    reason = _short_text(data.get("reason"), 300)
    if reason is False:
        return _error("The reason is too long.")

    return _run_order_action(
        business_id, order_id,
        """SELECT public.cancel_online_order(
               :business_id, :order_id, :user_id, :reason)""",
        {"reason": reason}, "Order cancelled.",
    )


@business_order_bp.route(
    "/api/businesses/<uuid:business_id>/orders/<uuid:order_id>/payment",
    methods=["POST"]
)
@business_permission_required("orders.manage")
def record_business_order_payment(business_id, order_id):
    data = request.get_json(silent=True)
    data = data if isinstance(data, dict) else {}

    method = data.get("method") or "cash"
    if method not in PAYMENT_METHODS:
        return _error("Payment method must be one of: " + ", ".join(PAYMENT_METHODS) + ".")

    reference = _short_text(data.get("reference"), 100)
    if reference is False:
        return _error("The payment reference is too long.")

    return _run_order_action(
        business_id, order_id,
        """SELECT public.record_online_order_payment(
               :business_id, :order_id, :method, :reference, :user_id)""",
        {"method": method, "reference": reference}, "Payment recorded.",
    )
