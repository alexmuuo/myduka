"""Business-scoped customer management for the UUID-based MyDuka schema."""
import re
import uuid
from datetime import date, datetime
from decimal import Decimal

from flask import Blueprint, g, jsonify, request
from sqlalchemy import text

from auth import business_permission_required
from extensions import db

business_customer_bp = Blueprint("business_customer_bp", __name__)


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


def _customer_select():
    return """
        SELECT
            c.id,
            c.business_id,
            'CUS-' || UPPER(SUBSTRING(REPLACE(c.id::text, '-', ''), 1, 8))
                AS customer_code,
            c.full_name,
            c.phone,
            c.email,
            c.location,
            c.customer_type,
            c.notes,
            c.is_active,
            c.created_at,
            c.updated_at,
            COALESCE(order_stats.total_orders, 0) AS total_orders,
            COALESCE(order_stats.total_spent, 0) AS total_spent
        FROM public.customers c
        LEFT JOIN LATERAL (
            SELECT
                COUNT(*) AS total_orders,
                COALESCE(
                    SUM(
                        CASE
                            WHEN o.payment_status = 'paid'
                             AND o.order_status <> 'cancelled'
                            THEN o.total_amount
                            ELSE 0
                        END
                    ),
                    0
                ) AS total_spent
            FROM public.online_orders o
            WHERE o.business_id = c.business_id
              AND o.customer_id = c.id
        ) order_stats ON TRUE
    """


def _load_customer(business_id, customer_id):
    row = db.session.execute(
        text(_customer_select() + """
            WHERE c.business_id = :business_id
              AND c.id = :customer_id
        """),
        {"business_id": business_id, "customer_id": customer_id},
    ).mappings().first()
    return dict(row) if row else None


def _validate_payload(data, existing=None):
    existing = existing or {}
    full_name = str(data.get("full_name", existing.get("full_name", "")) or "").strip()
    phone = str(data.get("phone", existing.get("phone", "")) or "").strip()
    email = str(data.get("email", existing.get("email", "")) or "").strip().lower()
    location = str(data.get("location", existing.get("location", "")) or "").strip()
    customer_type = str(
        data.get("customer_type", existing.get("customer_type", "individual")) or "individual"
    ).strip().lower()
    notes = str(data.get("notes", existing.get("notes", "")) or "").strip()
    is_active = data.get("is_active", existing.get("is_active", True))

    if not full_name:
        return None, "Customer name is required."
    if len(full_name) > 180:
        return None, "Customer name must be 180 characters or fewer."
    if not phone:
        return None, "Customer phone number is required."
    if len(phone) > 40:
        return None, "Customer phone number is too long."
    if email and not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        return None, "Enter a valid email address."
    if len(email) > 254:
        return None, "Customer email is too long."
    if customer_type not in {"individual", "business"}:
        return None, "Customer type must be individual or business."
    if len(location) > 250:
        return None, "Customer location must be 250 characters or fewer."
    if len(notes) > 5000:
        return None, "Customer notes must be 5,000 characters or fewer."
    if not isinstance(is_active, bool):
        return None, "Customer status must be active or inactive."

    return {
        "full_name": full_name,
        "phone": phone,
        "email": email or None,
        "location": location or None,
        "customer_type": customer_type,
        "notes": notes or None,
        "is_active": is_active,
    }, None


def _duplicate_phone(business_id, phone, exclude_id=None):
    query = """
        SELECT id
        FROM public.customers
        WHERE business_id = :business_id
          AND REGEXP_REPLACE(phone, '[[:space:]]+', '', 'g') =
              REGEXP_REPLACE(:phone, '[[:space:]]+', '', 'g')
    """
    params = {"business_id": business_id, "phone": phone}
    if exclude_id:
        query += " AND id <> :exclude_id"
        params["exclude_id"] = exclude_id
    return db.session.execute(text(query + " LIMIT 1"), params).first()


@business_customer_bp.route(
    "/api/businesses/<uuid:business_id>/customers",
    methods=["GET"]
)
@business_permission_required("customers.view")
def list_customers(business_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    search = str(request.args.get("search") or "").strip()
    status_filter = str(request.args.get("status") or "all").lower()
    type_filter = str(request.args.get("type") or "all").lower()
    limit = min(max(request.args.get("limit", 200, type=int), 1), 500)
    offset = max(request.args.get("offset", 0, type=int), 0)

    filters = ["c.business_id = :business_id"]
    params = {"business_id": business_id, "limit": limit, "offset": offset}

    if status_filter in {"active", "inactive"}:
        filters.append("c.is_active = :is_active")
        params["is_active"] = status_filter == "active"
    if type_filter in {"individual", "business"}:
        filters.append("c.customer_type = :customer_type")
        params["customer_type"] = type_filter
    if search:
        filters.append("""
            (
                c.full_name ILIKE :search
                OR c.phone ILIKE :search
                OR COALESCE(c.email, '') ILIKE :search
                OR COALESCE(c.location, '') ILIKE :search
                OR ('CUS-' || UPPER(SUBSTRING(REPLACE(c.id::text, '-', ''), 1, 8))) ILIKE :search
            )
        """)
        params["search"] = f"%{search}%"

    where = " AND ".join(filters)
    rows = db.session.execute(
        text(_customer_select() + f"""
            WHERE {where}
            ORDER BY c.created_at DESC, c.id DESC
            LIMIT :limit OFFSET :offset
        """),
        params,
    ).mappings().all()

    total = db.session.execute(
        text(f"SELECT COUNT(*) AS total FROM public.customers c WHERE {where}"),
        {key: value for key, value in params.items() if key not in ("limit", "offset")},
    ).mappings().first()["total"]

    stats = db.session.execute(
        text("""
            SELECT
                COUNT(*) AS total,
                COUNT(*) FILTER (WHERE is_active IS TRUE) AS active,
                COUNT(*) FILTER (WHERE is_active IS FALSE) AS inactive,
                COUNT(*) FILTER (WHERE customer_type = 'business') AS business
            FROM public.customers
            WHERE business_id = :business_id
        """),
        {"business_id": business_id},
    ).mappings().first()

    return jsonify({
        "status": "success",
        "customers": _json_safe([dict(row) for row in rows]),
        "total": int(total),
        "stats": _json_safe(dict(stats)),
        "limit": limit,
        "offset": offset,
    }), 200


@business_customer_bp.route(
    "/api/businesses/<uuid:business_id>/customers/<uuid:customer_id>",
    methods=["GET"]
)
@business_permission_required("customers.view")
def get_customer(business_id, customer_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    customer = _load_customer(business_id, customer_id)
    if not customer:
        return _error("Customer not found.", 404)

    return jsonify({
        "status": "success",
        "customer": _json_safe(customer),
    }), 200


@business_customer_bp.route(
    "/api/businesses/<uuid:business_id>/customers",
    methods=["POST"]
)
@business_permission_required("customers.create")
def create_customer(business_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return _error("A valid customer payload is required.")

    payload, error = _validate_payload(data)
    if error:
        return _error(error)

    if _duplicate_phone(business_id, payload["phone"]):
        return _error("A customer with this phone number already exists.", 409)

    try:
        customer_id = db.session.execute(
            text("""
                INSERT INTO public.customers (
                    business_id, full_name, phone, email, location,
                    customer_type, notes, is_active, created_at, updated_at
                )
                VALUES (
                    :business_id, :full_name, :phone, :email, :location,
                    :customer_type, :notes, :is_active, NOW(), NOW()
                )
                RETURNING id
            """),
            {"business_id": business_id, **payload},
        ).scalar_one()

        customer = _load_customer(business_id, customer_id)
        customer_payload = _json_safe(customer)
        db.session.commit()

        return jsonify({
            "status": "success",
            "message": "Customer created successfully.",
            "customer": customer_payload,
        }), 201
    except Exception:
        db.session.rollback()
        return _error("Unable to create customer. No changes were saved.", 500)


@business_customer_bp.route(
    "/api/businesses/<uuid:business_id>/customers/<uuid:customer_id>",
    methods=["PUT"]
)
@business_permission_required("customers.update")
def update_customer(business_id, customer_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    existing = _load_customer(business_id, customer_id)
    if not existing:
        return _error("Customer not found.", 404)

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return _error("A valid customer payload is required.")

    payload, error = _validate_payload(data, existing)
    if error:
        return _error(error)

    if _duplicate_phone(business_id, payload["phone"], customer_id):
        return _error("Another customer already uses this phone number.", 409)

    try:
        db.session.execute(
            text("""
                UPDATE public.customers
                SET full_name = :full_name,
                    phone = :phone,
                    email = :email,
                    location = :location,
                    customer_type = :customer_type,
                    notes = :notes,
                    is_active = :is_active,
                    updated_at = NOW()
                WHERE business_id = :business_id AND id = :customer_id
            """),
            {
                "business_id": business_id,
                "customer_id": customer_id,
                **payload,
            },
        )

        customer = _load_customer(business_id, customer_id)
        customer_payload = _json_safe(customer)
        db.session.commit()

        return jsonify({
            "status": "success",
            "message": "Customer updated successfully.",
            "customer": customer_payload,
        }), 200
    except Exception:
        db.session.rollback()
        return _error("Unable to update customer. No changes were saved.", 500)


@business_customer_bp.route(
    "/api/businesses/<uuid:business_id>/customers/<uuid:customer_id>/status",
    methods=["PATCH"]
)
@business_permission_required("customers.update")
def update_customer_status(business_id, customer_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    data = request.get_json(silent=True) or {}
    is_active = data.get("is_active")
    if not isinstance(is_active, bool):
        return _error("is_active must be true or false.")

    result = db.session.execute(
        text("""
            UPDATE public.customers
            SET is_active = :is_active, updated_at = NOW()
            WHERE business_id = :business_id AND id = :customer_id
            RETURNING id
        """),
        {
            "business_id": business_id,
            "customer_id": customer_id,
            "is_active": is_active,
        },
    ).first()

    if not result:
        db.session.rollback()
        return _error("Customer not found.", 404)

    customer = _load_customer(business_id, customer_id)
    customer_payload = _json_safe(customer)
    db.session.commit()

    return jsonify({
        "status": "success",
        "message": "Customer status updated.",
        "customer": customer_payload,
    }), 200


@business_customer_bp.route(
    "/api/businesses/<uuid:business_id>/customers/<uuid:customer_id>",
    methods=["DELETE"]
)
@business_permission_required("customers.update")
def deactivate_customer(business_id, customer_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    result = db.session.execute(
        text("""
            UPDATE public.customers
            SET is_active = FALSE, updated_at = NOW()
            WHERE business_id = :business_id AND id = :customer_id
            RETURNING id
        """),
        {"business_id": business_id, "customer_id": customer_id},
    ).first()

    if not result:
        db.session.rollback()
        return _error("Customer not found.", 404)

    db.session.commit()
    return jsonify({
        "status": "success",
        "message": "Customer deactivated. Historical orders are preserved.",
    }), 200
