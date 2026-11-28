"""Read-only business-scoped online order API.

Order status mutations are intentionally withheld until online-order batch
reservation/allocation is implemented. This module exposes persisted orders
without pretending that fulfilment actions are inventory-safe.
"""
import uuid
from datetime import date, datetime
from decimal import Decimal

from flask import Blueprint, g, jsonify, request
from sqlalchemy import text

from auth import accessible_branch_ids, business_permission_required
from extensions import db

business_order_bp = Blueprint("business_order_bp", __name__)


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
