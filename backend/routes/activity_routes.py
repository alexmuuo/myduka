"""Read-only business activity: stock movements, payments and subscription.

These feed the Stock History, Payments and Subscription pages of the business
admin. Every route is scoped to the signed-in member's business and, for
branch-scoped roles, to the branches they work in.
"""
import re
import uuid
from datetime import date, datetime
from decimal import Decimal

from flask import Blueprint, g, jsonify, request
from sqlalchemy import text

import alerts
from auth import accessible_branch_ids, business_permission_required
from extensions import db

activity_bp = Blueprint("activity_bp", __name__)

MOVEMENT_TYPE = re.compile(r"^[a-z_]{1,40}$")
PAYMENT_SOURCES = ("pos", "online")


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


def _page(args, default=50, maximum=200):
    """Return (limit, offset) from query arguments, clamped to safe values."""
    limit = args.get("limit", default, type=int)
    offset = args.get("offset", 0, type=int)
    limit = min(max(default if limit is None else limit, 1), maximum)
    offset = max(0 if offset is None else offset, 0)
    return limit, offset


def _parse_uuid(raw):
    """Return (value, ok). An absent value is (None, True)."""
    if raw in (None, "", "all"):
        return None, True
    try:
        return uuid.UUID(str(raw)), True
    except (ValueError, TypeError, AttributeError):
        return None, False


def _parse_moment(raw):
    """Return (datetime, ok). An absent value is (None, True)."""
    if not raw:
        return None, True
    value = str(raw).strip()
    if value.endswith("Z"):
        value = value[:-1] + "+00:00"
    try:
        return datetime.fromisoformat(value), True
    except ValueError:
        return None, False


def _branch_clauses(column, branch_id, params):
    """Limit rows to one branch, or to the member's branches when scoped.

    Returns (clauses, denied_response). `denied_response` is set when a
    branch-scoped member asks for a branch they do not work in.
    """
    scope = accessible_branch_ids()

    if branch_id:
        if scope is not None and branch_id not in scope:
            return [], _error("You do not have access to this branch.", 403)
        params["branch_id"] = branch_id
        return [f"{column} = :branch_id"], None

    if scope is not None:
        params["branch_ids"] = list(scope)
        return [f"{column} = ANY(CAST(:branch_ids AS uuid[]))"], None

    return [], None


# ============================================================
# STOCK MOVEMENTS
# ============================================================

@activity_bp.route(
    "/api/businesses/<uuid:business_id>/inventory/movements",
    methods=["GET"],
)
@business_permission_required("inventory.view")
def list_stock_movements(business_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    branch_id, ok = _parse_uuid(request.args.get("branch_id"))
    if not ok:
        return _error("A valid branch_id is required.")

    product_id, ok = _parse_uuid(request.args.get("product_id"))
    if not ok:
        return _error("A valid product_id is required.")

    movement_type = (request.args.get("movement_type") or "").strip().lower()
    if movement_type and not MOVEMENT_TYPE.match(movement_type):
        return _error("Invalid movement_type.")

    date_from, ok = _parse_moment(request.args.get("date_from"))
    if not ok:
        return _error("date_from must be an ISO date or time.")

    date_to, ok = _parse_moment(request.args.get("date_to"))
    if not ok:
        return _error("date_to must be an ISO date or time.")

    limit, offset = _page(request.args)

    params = {"business_id": business_id}
    filters = ["m.business_id = :business_id"]

    clauses, denied = _branch_clauses("m.branch_id", branch_id, params)
    if denied:
        return denied
    filters.extend(clauses)

    if product_id:
        filters.append("m.product_id = :product_id")
        params["product_id"] = product_id
    if movement_type:
        filters.append("m.movement_type = :movement_type")
        params["movement_type"] = movement_type
    if date_from:
        filters.append("m.created_at >= :date_from")
        params["date_from"] = date_from
    if date_to:
        filters.append("m.created_at < :date_to")
        params["date_to"] = date_to

    where = " AND ".join(filters)

    rows = db.session.execute(
        text(f"""
            SELECT
                m.id, m.branch_id, b.name AS branch_name,
                m.product_id,
                COALESCE(p.name, 'Deleted product') AS product_name,
                p.sku AS product_sku,
                m.movement_type, m.previous_stock, m.quantity_changed,
                m.new_stock, m.reference, m.notes,
                m.performed_by, pr.full_name AS performed_by_name,
                m.created_at
            FROM public.stock_movements m
            JOIN public.branches b
              ON b.id = m.branch_id AND b.business_id = m.business_id
            LEFT JOIN public.products p
              ON p.id = m.product_id AND p.business_id = m.business_id
            LEFT JOIN public.profiles pr ON pr.id = m.performed_by
            WHERE {where}
            ORDER BY m.created_at DESC, m.id DESC
            LIMIT :limit OFFSET :offset
        """),
        {**params, "limit": limit, "offset": offset},
    ).mappings().all()

    total = db.session.execute(
        text(f"SELECT COUNT(*) AS total FROM public.stock_movements m WHERE {where}"),
        params,
    ).mappings().first()["total"]

    return jsonify({
        "status": "success",
        "movements": _json_safe([dict(row) for row in rows]),
        "total": int(total),
        "limit": limit,
        "offset": offset,
    }), 200


# ============================================================
# PAYMENTS
# ============================================================

PAYMENTS_CTE = """
    WITH all_payments AS (
        SELECT
            'pos'::text AS source,
            pp.id,
            s.sale_number AS reference,
            pp.payment_method,
            pp.amount,
            pp.transaction_reference,
            CASE WHEN s.status = 'voided' THEN 'voided' ELSE 'completed' END
                AS status,
            pp.paid_at,
            s.branch_id,
            NULL::text AS customer_name
        FROM public.pos_sale_payments pp
        JOIN public.pos_sales s
          ON s.id = pp.sale_id AND s.business_id = pp.business_id
        WHERE pp.business_id = :business_id

        UNION ALL

        SELECT
            'online'::text AS source,
            op.id,
            o.order_number AS reference,
            op.payment_method,
            op.amount,
            op.transaction_reference,
            op.payment_status AS status,
            COALESCE(op.paid_at, op.created_at) AS paid_at,
            o.branch_id,
            o.customer_name
        FROM public.online_order_payments op
        JOIN public.online_orders o
          ON o.id = op.order_id AND o.business_id = op.business_id
        WHERE op.business_id = :business_id
    )
"""


@activity_bp.route(
    "/api/businesses/<uuid:business_id>/payments",
    methods=["GET"],
)
@business_permission_required("payments.view")
def list_payments(business_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    branch_id, ok = _parse_uuid(request.args.get("branch_id"))
    if not ok:
        return _error("A valid branch_id is required.")

    source = (request.args.get("source") or "").strip().lower()
    if source and source not in PAYMENT_SOURCES:
        return _error("source must be pos or online.")

    method = (request.args.get("method") or "").strip().lower()
    if method and not MOVEMENT_TYPE.match(method):
        return _error("Invalid payment method.")

    date_from, ok = _parse_moment(request.args.get("date_from"))
    if not ok:
        return _error("date_from must be an ISO date or time.")

    date_to, ok = _parse_moment(request.args.get("date_to"))
    if not ok:
        return _error("date_to must be an ISO date or time.")

    limit, offset = _page(request.args)

    params = {"business_id": business_id}
    filters = ["TRUE"]

    clauses, denied = _branch_clauses("ap.branch_id", branch_id, params)
    if denied:
        return denied
    filters.extend(clauses)

    if source:
        filters.append("ap.source = :source")
        params["source"] = source
    if method:
        filters.append("LOWER(ap.payment_method) = :method")
        params["method"] = method
    if date_from:
        filters.append("ap.paid_at >= :date_from")
        params["date_from"] = date_from
    if date_to:
        filters.append("ap.paid_at < :date_to")
        params["date_to"] = date_to

    where = " AND ".join(filters)

    rows = db.session.execute(
        text(f"""
            {PAYMENTS_CTE}
            SELECT ap.*, b.name AS branch_name
            FROM all_payments ap
            JOIN public.branches b
              ON b.id = ap.branch_id AND b.business_id = :business_id
            WHERE {where}
            ORDER BY ap.paid_at DESC, ap.id DESC
            LIMIT :limit OFFSET :offset
        """),
        {**params, "limit": limit, "offset": offset},
    ).mappings().all()

    totals = db.session.execute(
        text(f"""
            {PAYMENTS_CTE}
            SELECT
                COUNT(*) AS payment_count,
                COALESCE(SUM(ap.amount) FILTER (WHERE ap.status = 'completed'), 0)
                    AS collected
            FROM all_payments ap
            WHERE {where}
        """),
        params,
    ).mappings().first()

    by_method = db.session.execute(
        text(f"""
            {PAYMENTS_CTE}
            SELECT LOWER(ap.payment_method) AS payment_method,
                   COALESCE(SUM(ap.amount), 0) AS amount,
                   COUNT(*) AS payment_count
            FROM all_payments ap
            WHERE {where} AND ap.status = 'completed'
            GROUP BY LOWER(ap.payment_method)
            ORDER BY amount DESC
        """),
        params,
    ).mappings().all()

    return jsonify({
        "status": "success",
        "payments": _json_safe([dict(row) for row in rows]),
        "total": int(totals["payment_count"]),
        "summary": _json_safe({
            "collected": totals["collected"],
            "by_method": [dict(row) for row in by_method],
        }),
        "limit": limit,
        "offset": offset,
    }), 200


# ============================================================
# SUBSCRIPTION
# ============================================================

@activity_bp.route(
    "/api/businesses/<uuid:business_id>/subscription",
    methods=["GET"],
)
@business_permission_required("business.view")
def get_subscription(business_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    row = db.session.execute(
        text("""
            SELECT plan, status, trial_ends_at,
                   current_period_start, current_period_end, created_at
            FROM public.subscriptions
            WHERE business_id = :business_id
            ORDER BY created_at DESC
            LIMIT 1
        """),
        {"business_id": business_id},
    ).mappings().first()

    return jsonify({
        "status": "success",
        "subscription": _json_safe(dict(row)) if row else None,
    }), 200


# ============================================================
# NAVBAR ALERTS
# ============================================================

@activity_bp.route(
    "/api/businesses/<uuid:business_id>/alerts",
    methods=["GET"],
)
@business_permission_required()
def navbar_alerts(business_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    try:
        can_see_stock = "inventory.view" in getattr(g, "business_permissions", set())
        payload = alerts.navbar_alerts(
            db.session, business_id, can_see_stock, accessible_branch_ids()
        )
    except Exception:
        db.session.rollback()
        return _error("Unable to load alerts.", 500)

    response = jsonify({"status": "success", **payload})
    response.headers["Cache-Control"] = "no-store"
    return response, 200
