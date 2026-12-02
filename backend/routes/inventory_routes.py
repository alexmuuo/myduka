import json
import logging

from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from uuid import UUID

from flask import Blueprint, request, jsonify, g
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

import inventory_queries as q

from extensions import db
from auth import business_permission_required, accessible_branch_ids


inventory_bp = Blueprint(
    "inventory",
    __name__,
    url_prefix="/api/businesses/<uuid:business_id>/inventory"
)

logger = logging.getLogger("myduka.inventory")

MAX_ITEMS = 200
MAX_AMOUNT = Decimal("999999999")


# ============================================================
# HELPERS
# ============================================================

def error(message, status=400):
    return jsonify({
        "status": "error",
        "message": message
    }), status


def check_business_access(business_id):
    """The business in the URL must be the one the user was verified for."""

    if str(business_id) != str(g.business_id):
        return error("Business access denied.", 403)

    return None


def check_branch_access(*branch_ids):
    """Enforce branch assignments for branch-scoped business roles."""
    scope = accessible_branch_ids()
    if scope is None:
        return None
    for branch_id in branch_ids:
        if branch_id is not None and branch_id not in scope:
            return error("You do not have access to one or more selected branches.", 403)
    return None


def filter_accessible_rows(rows, *branch_fields):
    """Remove rows outside the caller's assigned branches."""
    scope = accessible_branch_ids()
    if scope is None:
        return rows
    return [
        row for row in rows
        if all(
            parse_uuid(row.get(field)) in scope
            for field in branch_fields
        )
    ]


def parse_uuid(value):
    try:
        return UUID(str(value))
    except (ValueError, TypeError, AttributeError):
        return None


def parse_decimal(value, places, minimum, label):
    """Return (Decimal, None) or (None, error message)."""

    if isinstance(value, bool) or value is None:
        return None, f"{label} is required."

    try:
        number = Decimal(str(value).strip())
    except (InvalidOperation, ValueError):
        return None, f"{label} must be a number."

    if not number.is_finite():
        return None, f"{label} must be a number."

    if number < minimum or number > MAX_AMOUNT:
        return None, f"{label} is out of range."

    if number != number.quantize(Decimal(1).scaleb(-places)):
        return None, f"{label} cannot have more than {places} decimal places."

    return number, None


def parse_date(value, label):
    if value in (None, ""):
        return None, None

    try:
        return date.fromisoformat(str(value)), None
    except ValueError:
        return None, f"{label} must be a date in YYYY-MM-DD format."


def clean_text(value, limit, label):
    """Return (text or None, error)."""

    if value is None:
        return None, None

    if not isinstance(value, str):
        return None, f"{label} must be text."

    value = value.strip()

    if len(value) > limit:
        return None, f"{label} cannot exceed {limit} characters."

    return (value or None), None


def get_pagination():
    try:
        limit = int(request.args.get("limit", 50))
        offset = int(request.args.get("offset", 0))
    except ValueError:
        return None, None

    return max(1, min(limit, 200)), max(0, offset)


def optional_uuid_arg(name):
    """Return (UUID or None, error response or None)."""

    raw = request.args.get(name)

    if not raw:
        return None, None

    parsed = parse_uuid(raw)

    if not parsed:
        return None, error(f"{name} is not a valid ID.")

    return parsed, None


def optional_date_range():
    """Return (from, to_exclusive, error response)."""

    date_from, err = parse_date(request.args.get("from"), "from")

    if err:
        return None, None, error(err)

    date_to, err = parse_date(request.args.get("to"), "to")

    if err:
        return None, None, error(err)

    if date_to:
        # `to` is inclusive for the user; the query uses an exclusive bound.
        date_to = date_to + timedelta(days=1)

    return date_from, date_to, None


def jsonable(value):
    if isinstance(value, Decimal):
        return float(value)

    if isinstance(value, (datetime, date)):
        return value.isoformat()

    if isinstance(value, UUID):
        return str(value)

    return value


def rows_to_dicts(result):
    return [
        {key: jsonable(val) for key, val in row._mapping.items()}
        for row in result
    ]


def database_error_response(exc, action):
    """Translate database errors into clear, safe API responses."""

    orig = getattr(exc, "orig", None)
    sqlstate = getattr(orig, "sqlstate", None)

    if sqlstate == "P0001":
        # RAISE EXCEPTION from our own stock functions: safe to show.
        diag = getattr(orig, "diag", None)
        message = getattr(diag, "message_primary", None) or str(orig)

        return error(message, 409 if "Insufficient" in message else 400)

    if sqlstate == "23505":
        return error(
            "A record with this reference already exists. "
            "Use a different reference.",
            409
        )

    if sqlstate in ("23503", "23514", "22P02", "22007", "22003"):
        return error(
            "The request refers to a branch, product or supplier "
            "that is not part of this business, or contains an "
            "invalid value."
        )

    logger.exception("Inventory database error while %s.", action)

    return error("Unable to complete the request.", 500)


# ============================================================
# STOCK LEVELS (quantities only, no cost data)
# ============================================================

@inventory_bp.route("/stock", methods=["GET"])
@business_permission_required("inventory.view")
def get_stock_levels(business_id):

    denied = check_business_access(business_id)

    if denied:
        return denied

    branch_id, bad = optional_uuid_arg("branch_id")

    if bad:
        return bad

    try:
        params = {"business_id": business_id}

        denied = check_branch_access(branch_id)
        if denied:
            return denied

        if branch_id:
            params["branch_id"] = branch_id

        rows = rows_to_dicts(
            db.session.execute(
                text(q.stock_levels(branch=bool(branch_id))),
                params
            )
        )

        rows = filter_accessible_rows(rows, "branch_id")
        return jsonify({
            "status": "success",
            "stock": rows,
            "total": len(rows)
        }), 200

    except DBAPIError as exc:
        db.session.rollback()
        return database_error_response(exc, "listing stock")

    finally:
        db.session.remove()


# ============================================================
# NEXT SELLING PRICE FOR THE POS (selling price only)
# ============================================================

@inventory_bp.route("/next-price", methods=["GET"])
@business_permission_required("sales.create")
def get_next_price(business_id):

    denied = check_business_access(business_id)

    if denied:
        return denied

    branch_id = parse_uuid(request.args.get("branch_id"))
    product_id = parse_uuid(request.args.get("product_id"))

    if not branch_id or not product_id:
        return error("branch_id and product_id are required.")

    denied = check_branch_access(branch_id)
    if denied:
        return denied

    try:
        row = db.session.execute(
            text(q.NEXT_PRICE),
            {
                "business_id": business_id,
                "branch_id": branch_id,
                "product_id": product_id,
            }
        ).first()

        if not row or row._mapping["batch_id"] is None:
            return error("No stock is available for this product.", 404)

        data = {
            key: jsonable(val)
            for key, val in row._mapping.items()
        }

        return jsonify({
            "status": "success",
            "next_price": data
        }), 200

    except DBAPIError as exc:
        db.session.rollback()
        return database_error_response(exc, "finding next price")

    finally:
        db.session.remove()


# ============================================================
# RECEIVE STOCK
# ============================================================

def validate_receipt_items(raw_items, business_id):
    """Return (clean items for the SQL function, error message)."""

    if not isinstance(raw_items, list) or not raw_items:
        return None, "At least one item is required."

    if len(raw_items) > MAX_ITEMS:
        return None, f"A receipt cannot have more than {MAX_ITEMS} items."

    items = []
    missing_price_ids = set()

    for position, raw in enumerate(raw_items, start=1):

        if not isinstance(raw, dict):
            return None, f"Item {position} is invalid."

        product_id = parse_uuid(raw.get("product_id"))

        if not product_id:
            return None, f"Item {position}: a valid product is required."

        quantity, err = parse_decimal(
            raw.get("quantity"), 3, Decimal("0.001"),
            f"Item {position} quantity"
        )

        if err:
            return None, err

        batch_number, err = clean_text(
            raw.get("batch_number"), 100, f"Item {position} batch number"
        )

        if err:
            return None, err

        expiry, err = parse_date(
            raw.get("expiry_date"), f"Item {position} expiry date"
        )

        if err:
            return None, err

        item = {
            "product_id": str(product_id),
            "quantity": str(quantity),
            "batch_number": batch_number,
            "expiry_date": expiry.isoformat() if expiry else None,
            "buying_price": None,
            "selling_price": None,
        }

        for field, label in (
            ("buying_price", "buying price"),
            ("selling_price", "selling price"),
        ):
            if raw.get(field) in (None, ""):
                missing_price_ids.add(product_id)
                continue

            price, err = parse_decimal(
                raw.get(field), 2, Decimal("0"),
                f"Item {position} {label}"
            )

            if err:
                return None, err

            item[field] = str(price)

        items.append(item)

    # Omitted prices fall back to the catalogue defaults, which the
    # owner can still override per receipt by sending explicit values.
    if missing_price_ids:
        rows = db.session.execute(
            text(q.PRODUCT_DEFAULT_PRICES),
            {
                "business_id": business_id,
                "product_ids": "{" + ",".join(
                    str(pid) for pid in missing_price_ids
                ) + "}",
            }
        )

        defaults = {row.id: row for row in rows}

        for position, item in enumerate(items, start=1):
            product = defaults.get(UUID(item["product_id"]))

            for field in ("buying_price", "selling_price"):
                if item[field] is not None:
                    continue

                if product is None:
                    return None, (
                        f"Item {position}: product not found "
                        "in this business."
                    )

                value = getattr(product, field)

                if value is None:
                    return None, (
                        f"Item {position}: enter a {field.replace('_', ' ')} "
                        "(the product has no default)."
                    )

                item[field] = str(value)

    return items, None


@inventory_bp.route("/receipts", methods=["POST"])
@business_permission_required("inventory.receive")
def receive_stock(business_id):

    denied = check_business_access(business_id)

    if denied:
        return denied

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return error("A valid JSON request body is required.")

    branch_id = parse_uuid(data.get("branch_id"))

    if not branch_id:
        return error("A valid branch is required.")

    denied = check_branch_access(branch_id)
    if denied:
        return denied

    supplier_id = None

    if data.get("supplier_id"):
        supplier_id = parse_uuid(data.get("supplier_id"))

        if not supplier_id:
            return error("The supplier is not valid.")

    reference, err = clean_text(data.get("reference"), 60, "Reference")

    if err:
        return error(err)

    notes, err = clean_text(data.get("notes"), 500, "Notes")

    if err:
        return error(err)

    try:
        items, err = validate_receipt_items(
            data.get("items"), business_id
        )

        if err:
            return error(err)

        receipt_id = db.session.execute(
            text(q.RECEIVE_STOCK),
            {
                "business_id": business_id,
                "branch_id": branch_id,
                "user_id": g.current_user_id,
                "items": json.dumps(items),
                "supplier_id": supplier_id,
                "reference": reference,
                "notes": notes,
            }
        ).scalar()

        db.session.commit()

        receipt = _load_receipt(business_id, receipt_id)

        return jsonify({
            "status": "success",
            "message": "Stock received successfully.",
            "receipt": receipt
        }), 201

    except DBAPIError as exc:
        db.session.rollback()
        return database_error_response(exc, "receiving stock")

    except Exception:
        db.session.rollback()
        logger.exception("Unexpected error while receiving stock.")
        return error("An unexpected error occurred.", 500)

    finally:
        db.session.remove()


def _load_receipt(business_id, receipt_id):
    params = {"business_id": business_id, "receipt_id": receipt_id}

    header = db.session.execute(
        text(q.RECEIPT_DETAIL), params
    ).first()

    if not header:
        return None

    receipt = {
        key: jsonable(val) for key, val in header._mapping.items()
    }

    receipt["items"] = rows_to_dicts(
        db.session.execute(text(q.RECEIPT_BATCHES), params)
    )

    return receipt


@inventory_bp.route("/receipts", methods=["GET"])
@business_permission_required("inventory.view_cost")
def list_receipts(business_id):

    denied = check_business_access(business_id)

    if denied:
        return denied

    branch_id, bad = optional_uuid_arg("branch_id")

    if bad:
        return bad

    date_from, date_to, bad = optional_date_range()

    if bad:
        return bad

    limit, offset = get_pagination()

    if limit is None:
        return error("limit and offset must be numbers.")

    try:
        rows_sql, count_sql = q.receipt_list(
            branch=bool(branch_id),
            date_from=bool(date_from),
            date_to=bool(date_to)
        )

        params = {"business_id": business_id}

        denied = check_branch_access(branch_id)
        if denied:
            return denied

        if branch_id:
            params["branch_id"] = branch_id
        if date_from:
            params["date_from"] = date_from
        if date_to:
            params["date_to"] = date_to

        total = db.session.execute(text(count_sql), params).scalar()

        rows = rows_to_dicts(
            db.session.execute(
                text(rows_sql),
                {**params, "limit": limit, "offset": offset}
            )
        )
        rows = filter_accessible_rows(rows, "branch_id")

        return jsonify({
            "status": "success",
            "receipts": rows,
            "total": len(rows),
            "limit": limit,
            "offset": offset
        }), 200

    except DBAPIError as exc:
        db.session.rollback()
        return database_error_response(exc, "listing receipts")

    finally:
        db.session.remove()


@inventory_bp.route("/receipts/<uuid:receipt_id>", methods=["GET"])
@business_permission_required("inventory.view_cost")
def get_receipt(business_id, receipt_id):

    denied = check_business_access(business_id)

    if denied:
        return denied

    try:
        receipt = _load_receipt(business_id, receipt_id)

        if not receipt:
            return error("Receipt not found.", 404)

        denied = check_branch_access(parse_uuid(receipt.get("branch_id")))
        if denied:
            return denied

        return jsonify({
            "status": "success",
            "receipt": receipt
        }), 200

    except DBAPIError as exc:
        db.session.rollback()
        return database_error_response(exc, "loading a receipt")

    finally:
        db.session.remove()


# ============================================================
# BATCHES, VALUATION, PROFITABILITY
# ============================================================

@inventory_bp.route("/batches", methods=["GET"])
@business_permission_required("inventory.view_cost")
def list_batches(business_id):

    denied = check_business_access(business_id)

    if denied:
        return denied

    branch_id, bad = optional_uuid_arg("branch_id")

    if bad:
        return bad

    product_id, bad = optional_uuid_arg("product_id")

    if bad:
        return bad

    expiring_before, err = parse_date(
        request.args.get("expiring_before"), "expiring_before"
    )

    if err:
        return error(err)

    include_empty = (
        request.args.get("include_empty", "false").lower()
        in ("true", "1")
    )

    limit, offset = get_pagination()

    if limit is None:
        return error("limit and offset must be numbers.")

    try:
        rows_sql, count_sql = q.batch_list(
            branch=bool(branch_id),
            product=bool(product_id),
            include_empty=include_empty,
            expiring_before=bool(expiring_before)
        )

        params = {"business_id": business_id}

        if branch_id:
            params["branch_id"] = branch_id
        if product_id:
            params["product_id"] = product_id
        if expiring_before:
            params["expiring_before"] = expiring_before

        total = db.session.execute(text(count_sql), params).scalar()

        rows = rows_to_dicts(
            db.session.execute(
                text(rows_sql),
                {**params, "limit": limit, "offset": offset}
            )
        )
        rows = filter_accessible_rows(rows, "branch_id")

        return jsonify({
            "status": "success",
            "batches": rows,
            "total": len(rows),
            "limit": limit,
            "offset": offset
        }), 200

    except DBAPIError as exc:
        db.session.rollback()
        return database_error_response(exc, "listing batches")

    finally:
        db.session.remove()


@inventory_bp.route("/valuation", methods=["GET"])
@business_permission_required("inventory.view_cost")
def get_valuation(business_id):

    denied = check_business_access(business_id)

    if denied:
        return denied

    branch_id, bad = optional_uuid_arg("branch_id")

    if bad:
        return bad

    try:
        params = {"business_id": business_id}

        denied = check_branch_access(branch_id)
        if denied:
            return denied

        if branch_id:
            params["branch_id"] = branch_id

        rows = rows_to_dicts(
            db.session.execute(
                text(q.valuation(branch=bool(branch_id))),
                params
            )
        )

        rows = filter_accessible_rows(rows, "branch_id")
        return jsonify({
            "status": "success",
            "valuation": rows,
            "totals": {
                "cost_value": round(
                    sum(r["cost_value"] or 0 for r in rows), 2
                ),
                "potential_sales_value": round(
                    sum(r["potential_sales_value"] or 0 for r in rows), 2
                ),
            }
        }), 200

    except DBAPIError as exc:
        db.session.rollback()
        return database_error_response(exc, "valuing stock")

    finally:
        db.session.remove()


@inventory_bp.route("/profitability", methods=["GET"])
@business_permission_required("reports.view", "inventory.view_cost")
def get_profitability(business_id):

    denied = check_business_access(business_id)

    if denied:
        return denied

    branch_id, bad = optional_uuid_arg("branch_id")

    if bad:
        return bad

    date_from, date_to, bad = optional_date_range()

    if bad:
        return bad

    try:
        params = {"business_id": business_id}

        if branch_id:
            params["branch_id"] = branch_id
        if date_from:
            params["date_from"] = date_from
        if date_to:
            params["date_to"] = date_to

        rows = rows_to_dicts(
            db.session.execute(
                text(q.profitability(
                    branch=bool(branch_id),
                    date_from=bool(date_from),
                    date_to=bool(date_to)
                )),
                params
            )
        )

        rows = filter_accessible_rows(rows, "branch_id")
        return jsonify({
            "status": "success",
            "profitability": rows,
            "totals": {
                "revenue": round(sum(r["revenue"] or 0 for r in rows), 2),
                "cost": round(sum(r["cost"] or 0 for r in rows), 2),
                "gross_profit": round(
                    sum(r["gross_profit"] or 0 for r in rows), 2
                ),
            }
        }), 200

    except DBAPIError as exc:
        db.session.rollback()
        return database_error_response(exc, "calculating profitability")

    finally:
        db.session.remove()


# ============================================================
# TRANSFERS
# ============================================================

@inventory_bp.route("/transfers", methods=["POST"])
@business_permission_required("inventory.transfer")
def create_transfer(business_id):

    denied = check_business_access(business_id)

    if denied:
        return denied

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return error("A valid JSON request body is required.")

    from_branch_id = parse_uuid(data.get("from_branch_id"))
    to_branch_id = parse_uuid(data.get("to_branch_id"))

    if not from_branch_id or not to_branch_id:
        return error("Source and destination branches are required.")

    if from_branch_id == to_branch_id:
        return error("Source and destination branches must differ.")

    denied = check_branch_access(from_branch_id, to_branch_id)
    if denied:
        return denied

    reference, err = clean_text(data.get("reference"), 60, "Reference")

    if err:
        return error(err)

    notes, err = clean_text(data.get("notes"), 500, "Notes")

    if err:
        return error(err)

    raw_items = data.get("items")

    if not isinstance(raw_items, list) or not raw_items:
        return error("At least one item is required.")

    if len(raw_items) > MAX_ITEMS:
        return error(f"A transfer cannot have more than {MAX_ITEMS} items.")

    items = []
    seen_products = set()

    for position, raw in enumerate(raw_items, start=1):

        if not isinstance(raw, dict):
            return error(f"Item {position} is invalid.")

        product_id = parse_uuid(raw.get("product_id"))

        if not product_id:
            return error(f"Item {position}: a valid product is required.")

        if product_id in seen_products:
            return error(
                f"Item {position}: each product can appear only once."
            )

        seen_products.add(product_id)

        quantity, err = parse_decimal(
            raw.get("quantity"), 3, Decimal("0.001"),
            f"Item {position} quantity"
        )

        if err:
            return error(err)

        items.append({
            "product_id": str(product_id),
            "quantity": str(quantity),
        })

    try:
        transfer_id = db.session.execute(
            text(q.EXECUTE_TRANSFER),
            {
                "business_id": business_id,
                "from_branch_id": from_branch_id,
                "to_branch_id": to_branch_id,
                "user_id": g.current_user_id,
                "items": json.dumps(items),
                "reference": reference,
                "notes": notes,
            }
        ).scalar()

        db.session.commit()

        return jsonify({
            "status": "success",
            "message": "Stock transferred successfully.",
            "transfer": _load_transfer(business_id, transfer_id)
        }), 201

    except DBAPIError as exc:
        db.session.rollback()
        return database_error_response(exc, "transferring stock")

    except Exception:
        db.session.rollback()
        logger.exception("Unexpected error while transferring stock.")
        return error("An unexpected error occurred.", 500)

    finally:
        db.session.remove()


ADJUSTMENT_TYPES = ("damage", "correction", "adjustment")


def parse_adjustment_payload(data):
    """Validate a stock adjustment request: (payload, None) or (None, message).

    Each item changes one specific batch by a signed quantity. The database
    function repeats the important checks; this gives clear messages first.
    """

    if not isinstance(data, dict):
        return None, "A valid JSON request body is required."

    branch_id = parse_uuid(data.get("branch_id"))

    if not branch_id:
        return None, "A branch is required."

    movement_type = data.get("adjustment_type")

    if movement_type not in ADJUSTMENT_TYPES:
        return None, "Choose what kind of adjustment this is."

    reason, err = clean_text(data.get("reason"), 300, "Reason")

    if err:
        return None, err

    if not reason or len(reason) < 3:
        return None, "A reason is required (at least 3 characters)."

    reference, err = clean_text(data.get("reference"), 60, "Reference")

    if err:
        return None, err

    raw_items = data.get("items")

    if not isinstance(raw_items, list) or not raw_items:
        return None, "At least one item is required."

    if len(raw_items) > MAX_ITEMS:
        return None, f"An adjustment cannot have more than {MAX_ITEMS} items."

    items = []
    seen_batches = set()

    for position, raw in enumerate(raw_items, start=1):

        if not isinstance(raw, dict):
            return None, f"Item {position} is invalid."

        product_id = parse_uuid(raw.get("product_id"))
        batch_id = parse_uuid(raw.get("batch_id"))

        if not product_id or not batch_id:
            return None, f"Item {position}: choose a product and a batch."

        if batch_id in seen_batches:
            return None, f"Item {position}: each batch can appear only once."

        seen_batches.add(batch_id)

        change, err = parse_decimal(
            raw.get("quantity_change"), 3, -MAX_AMOUNT,
            f"Item {position} quantity"
        )

        if err:
            return None, err

        if change == 0:
            return None, f"Item {position}: the quantity cannot be zero."

        if movement_type == "damage" and change > 0:
            return None, (
                f"Item {position}: damaged or expired stock can only be "
                "removed."
            )

        items.append({
            "product_id": str(product_id),
            "batch_id": str(batch_id),
            "quantity_change": str(change),
        })

    return {
        "branch_id": branch_id,
        "movement_type": movement_type,
        "reason": reason,
        "reference": reference,
        "items": items,
    }, None


@inventory_bp.route("/adjustments", methods=["POST"])
@business_permission_required("inventory.adjust")
def create_adjustment(business_id):

    denied = check_business_access(business_id)

    if denied:
        return denied

    payload, err = parse_adjustment_payload(request.get_json(silent=True))

    if err:
        return error(err)

    denied = check_branch_access(payload["branch_id"])

    if denied:
        return denied

    try:
        reference = db.session.execute(
            text(q.EXECUTE_ADJUSTMENT),
            {
                "business_id": business_id,
                "branch_id": payload["branch_id"],
                "user_id": g.current_user_id,
                "movement_type": payload["movement_type"],
                "reason": payload["reason"],
                "items": json.dumps(payload["items"]),
                "reference": payload["reference"],
            }
        ).scalar()

        db.session.commit()

        movements = rows_to_dicts(
            db.session.execute(
                text(q.ADJUSTMENT_MOVEMENTS),
                {
                    "business_id": business_id,
                    "branch_id": payload["branch_id"],
                    "reference": reference,
                }
            )
        )

        return jsonify({
            "status": "success",
            "message": "Stock adjusted successfully.",
            "reference": reference,
            "movements": movements
        }), 201

    except DBAPIError as exc:
        db.session.rollback()
        return database_error_response(exc, "adjusting stock")

    except Exception:
        db.session.rollback()
        logger.exception("Unexpected error while adjusting stock.")
        return error("An unexpected error occurred.", 500)

    finally:
        db.session.remove()


def _load_transfer(business_id, transfer_id):
    params = {"business_id": business_id, "transfer_id": transfer_id}

    header = db.session.execute(
        text(q.TRANSFER_DETAIL), params
    ).first()

    if not header:
        return None

    transfer = {
        key: jsonable(val) for key, val in header._mapping.items()
    }

    transfer["items"] = rows_to_dicts(
        db.session.execute(text(q.TRANSFER_ITEMS), params)
    )

    return transfer


@inventory_bp.route("/transfers", methods=["GET"])
@business_permission_required("inventory.transfer")
def list_transfers(business_id):

    denied = check_business_access(business_id)

    if denied:
        return denied

    branch_id, bad = optional_uuid_arg("branch_id")

    if bad:
        return bad

    limit, offset = get_pagination()

    if limit is None:
        return error("limit and offset must be numbers.")

    try:
        rows_sql, count_sql = q.transfer_list(branch=bool(branch_id))

        params = {"business_id": business_id}

        if branch_id:
            params["branch_id"] = branch_id

        total = db.session.execute(text(count_sql), params).scalar()

        rows = rows_to_dicts(
            db.session.execute(
                text(rows_sql),
                {**params, "limit": limit, "offset": offset}
            )
        )
        rows = filter_accessible_rows(
            rows, "from_branch_id", "to_branch_id"
        )

        return jsonify({
            "status": "success",
            "transfers": rows,
            "total": len(rows),
            "limit": limit,
            "offset": offset
        }), 200

    except DBAPIError as exc:
        db.session.rollback()
        return database_error_response(exc, "listing transfers")

    finally:
        db.session.remove()


@inventory_bp.route("/transfers/<uuid:transfer_id>", methods=["GET"])
@business_permission_required("inventory.view_cost", "inventory.transfer")
def get_transfer(business_id, transfer_id):

    denied = check_business_access(business_id)

    if denied:
        return denied

    try:
        transfer = _load_transfer(business_id, transfer_id)

        if not transfer:
            return error("Transfer not found.", 404)

        denied = check_branch_access(
            parse_uuid(transfer.get("from_branch_id")),
            parse_uuid(transfer.get("to_branch_id"))
        )
        if denied:
            return denied

        return jsonify({
            "status": "success",
            "transfer": transfer
        }), 200

    except DBAPIError as exc:
        db.session.rollback()
        return database_error_response(exc, "loading a transfer")

    finally:
        db.session.remove()
