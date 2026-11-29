"""Storefront API.

Public (no sign-in) read endpoints under /api/storefront/<slug> serve the
customer shop. They only ever expose a *published* shop of an *active*
business, and never return cost data (buying prices, batch costs).

POST /api/storefront/<slug>/orders places a guest order (pay on delivery or
pickup). Prices and stock are decided by the database function
place_online_order; nothing price-related from the browser is trusted.

Owner endpoints under /api/businesses/<id>/storefront manage the shop
settings, including the single online fulfilment branch.

Pricing and availability rules:
- The price shown is the selling price of the next saleable batch at the
  fulfilment branch (same FEFO/FIFO rule as the POS), never the mutable
  catalogue default price.
- available_quantity = branch stock - active reservations, never below 0.
"""
import json
import logging
import re
import uuid
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

from flask import Blueprint, g, jsonify, request
from sqlalchemy import text

from auth import business_permission_required
from extensions import db
import customer_auth
from order_notifications import notify_new_order

storefront_bp = Blueprint("storefront_bp", __name__)
logger = logging.getLogger("myduka.storefront")

SLUG_PATTERN = re.compile(r"^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$")
COLOR_PATTERN = re.compile(r"^#[0-9a-fA-F]{6}$")
PUBLIC_CACHE = "public, max-age=30"
MAX_PAGE = 100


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


def _public(payload, status=200):
    response = jsonify(_json_safe(payload))
    response.status_code = status
    response.headers["Cache-Control"] = PUBLIC_CACHE
    return response


def _uuid(value):
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError, AttributeError):
        return None


def normalize_slug(value):
    """Return a valid lower-case shop slug, or None."""
    if not isinstance(value, str):
        return None
    slug = value.strip().lower()
    return slug if SLUG_PATTERN.match(slug) else None


def clean_text(value, maximum):
    """None for missing/blank, False for invalid, else the stripped text."""
    if value is None:
        return None
    if not isinstance(value, str):
        return False
    value = value.strip()
    if len(value) > maximum:
        return False
    return value or None


def parse_money(value):
    """Non-negative amount with at most 2 decimals, else None."""
    if isinstance(value, bool) or value is None or value == "":
        return None
    try:
        number = Decimal(str(value).strip())
    except (InvalidOperation, ValueError, TypeError):
        return None
    if not number.is_finite() or number < 0:
        return None
    if number.as_tuple().exponent < -2 or number > Decimal("9999999999.99"):
        return None
    return number


def parse_page(args):
    limit = min(max(args.get("limit", 24, type=int), 1), MAX_PAGE)
    offset = max(args.get("offset", 0, type=int), 0)
    return limit, offset


# ---------------------------------------------------------------------------
# Shop lookup
# ---------------------------------------------------------------------------

def _resolve_fulfilment_branch(business_id, configured_branch_id):
    """The owner's chosen active branch.

    Until the owner chooses one, the active Main Branch is used. If the chosen
    branch has since been deactivated, return None (orders are disabled)
    rather than silently selling from a different branch.
    """
    if configured_branch_id is not None:
        row = db.session.execute(
            text("""
                SELECT id FROM public.branches
                WHERE id = :branch_id
                  AND business_id = :business_id
                  AND is_active IS TRUE
            """),
            {"branch_id": configured_branch_id, "business_id": business_id},
        ).first()
    else:
        row = db.session.execute(
            text("""
                SELECT id FROM public.branches
                WHERE business_id = :business_id
                  AND is_main IS TRUE
                  AND is_active IS TRUE
                ORDER BY created_at
                LIMIT 1
            """),
            {"business_id": business_id},
        ).first()
    return row[0] if row else None


def _load_published_shop(slug):
    shop = db.session.execute(
        text("""
            SELECT s.business_id, s.store_name, s.store_description, s.logo_url,
                   s.banner_url, s.primary_color, s.secondary_color,
                   s.contact_phone, s.contact_email, s.slug,
                   s.allow_guest_checkout, s.allow_customer_accounts,
                   s.delivery_enabled, s.pickup_enabled,
                   s.minimum_order_amount, s.fulfilment_branch_id,
                   b.name AS business_name
            FROM public.storefront_settings s
            JOIN public.businesses b ON b.id = s.business_id
            WHERE lower(s.slug) = :slug
              AND s.is_published IS TRUE
              AND b.is_active IS TRUE
        """),
        {"slug": slug},
    ).mappings().first()
    if not shop:
        return None, None
    branch_id = _resolve_fulfilment_branch(
        shop["business_id"], shop["fulfilment_branch_id"]
    )
    return dict(shop), branch_id


def _shop_payload(shop, branch_id):
    return {
        "slug": shop["slug"],
        "name": shop["store_name"] or shop["business_name"],
        "description": shop["store_description"],
        "logo_url": shop["logo_url"],
        "banner_url": shop["banner_url"],
        "primary_color": shop["primary_color"],
        "secondary_color": shop["secondary_color"],
        "contact_phone": shop["contact_phone"],
        "contact_email": shop["contact_email"],
        "allow_guest_checkout": bool(shop["allow_guest_checkout"]),
        "allow_customer_accounts": shop.get("allow_customer_accounts") is not False,
        "delivery_enabled": bool(shop["delivery_enabled"]),
        "pickup_enabled": bool(shop["pickup_enabled"]),
        "minimum_order_amount": shop["minimum_order_amount"] or Decimal("0"),
        # Orders need a branch with stock to draw from.
        "orders_enabled": branch_id is not None,
    }


PRODUCT_SELECT = """
    SELECT p.id, p.name, p.description, p.image_url, p.unit,
           p.category_id, c.name AS category_name,
           nb.selling_price AS price,
           GREATEST(COALESCE(st.quantity, 0) - COALESCE(rs.reserved, 0), 0)
               AS available_quantity
    FROM public.products p
    LEFT JOIN public.categories c
           ON c.id = p.category_id AND c.business_id = p.business_id
    LEFT JOIN public.branch_product_stock st
           ON st.business_id = p.business_id
          AND st.branch_id = :branch_id
          AND st.product_id = p.id
    LEFT JOIN LATERAL (
        SELECT SUM(r.quantity) AS reserved
        FROM public.stock_reservations r
        WHERE r.business_id = p.business_id
          AND r.branch_id = :branch_id
          AND r.product_id = p.id
          AND r.status = 'active'
    ) rs ON TRUE
    LEFT JOIN LATERAL (
        SELECT b.selling_price
        FROM public.stock_batches b
        WHERE b.business_id = p.business_id
          AND b.branch_id = :branch_id
          AND b.product_id = p.id
          AND b.quantity_remaining > 0
        ORDER BY
          (CASE WHEN public.inventory_policy(p.business_id) = 'fefo'
                THEN b.expiry_date END) ASC NULLS LAST,
          b.received_at ASC,
          b.id ASC
        LIMIT 1
    ) nb ON TRUE
    WHERE p.business_id = :business_id
      AND p.is_active IS TRUE
      AND (p.category_id IS NULL OR c.is_active IS NOT FALSE)
"""


def serialize_product(row):
    available = row["available_quantity"] or Decimal("0")
    in_stock = available > 0 and row["price"] is not None
    return {
        "id": row["id"],
        "name": row["name"],
        "description": row["description"],
        "image_url": row["image_url"],
        "unit": row["unit"],
        "category_id": row["category_id"],
        "category": row["category_name"],
        # No price is shown without stock: the price belongs to a batch.
        "price": row["price"] if in_stock else None,
        "available_quantity": available if in_stock else Decimal("0"),
        "in_stock": in_stock,
    }


# ---------------------------------------------------------------------------
# Public endpoints
# ---------------------------------------------------------------------------

@storefront_bp.route("/api/storefront/<slug>", methods=["GET"])
def get_storefront(slug):
    slug = normalize_slug(slug)
    shop, branch_id = _load_published_shop(slug) if slug else (None, None)
    if not shop:
        return _error("Shop not found.", 404)
    return _public({"status": "success", "shop": _shop_payload(shop, branch_id)})


@storefront_bp.route("/api/storefront/<slug>/categories", methods=["GET"])
def list_storefront_categories(slug):
    slug = normalize_slug(slug)
    shop, branch_id = _load_published_shop(slug) if slug else (None, None)
    if not shop:
        return _error("Shop not found.", 404)

    rows = db.session.execute(
        text("""
            SELECT c.id, c.name, c.description,
                   COUNT(p.id) AS product_count
            FROM public.categories c
            JOIN public.products p
              ON p.category_id = c.id
             AND p.business_id = c.business_id
             AND p.is_active IS TRUE
            WHERE c.business_id = :business_id
              AND c.is_active IS NOT FALSE
            GROUP BY c.id, c.name, c.description
            ORDER BY c.name
        """),
        {"business_id": shop["business_id"]},
    ).mappings().all()
    return _public({"status": "success", "categories": [dict(r) for r in rows]})


@storefront_bp.route("/api/storefront/<slug>/products", methods=["GET"])
def list_storefront_products(slug):
    slug = normalize_slug(slug)
    shop, branch_id = _load_published_shop(slug) if slug else (None, None)
    if not shop:
        return _error("Shop not found.", 404)

    limit, offset = parse_page(request.args)
    params = {
        "business_id": shop["business_id"],
        "branch_id": branch_id,
        "limit": limit,
        "offset": offset,
    }
    filters = ""

    search = clean_text(request.args.get("search"), 80)
    if search is False:
        return _error("Search text is too long.")
    if search:
        # Escape LIKE wildcards so customers cannot craft broad patterns.
        escaped = (
            search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        )
        params["search"] = f"%{escaped}%"
        filters += " AND p.name ILIKE :search ESCAPE '\\'"

    category_id = request.args.get("category_id")
    if category_id:
        category_uuid = _uuid(category_id)
        if not category_uuid:
            return _error("Invalid category.")
        params["category_id"] = category_uuid
        filters += " AND p.category_id = :category_id"

    if branch_id is None:
        return _public({
            "status": "success", "products": [], "total": 0,
            "limit": limit, "offset": offset, "orders_enabled": False,
        })

    total = db.session.execute(
        text(f"SELECT COUNT(*) FROM ({PRODUCT_SELECT}{filters}) counted"),
        params,
    ).scalar()
    rows = db.session.execute(
        text(
            f"{PRODUCT_SELECT}{filters} "
            "ORDER BY (nb.selling_price IS NULL), p.name, p.id "
            "LIMIT :limit OFFSET :offset"
        ),
        params,
    ).mappings().all()

    return _public({
        "status": "success",
        "products": [serialize_product(r) for r in rows],
        "total": total,
        "limit": limit,
        "offset": offset,
        "orders_enabled": True,
    })


@storefront_bp.route(
    "/api/storefront/<slug>/products/<uuid:product_id>", methods=["GET"]
)
def get_storefront_product(slug, product_id):
    slug = normalize_slug(slug)
    shop, branch_id = _load_published_shop(slug) if slug else (None, None)
    if not shop or branch_id is None:
        return _error("Product not found.", 404)

    row = db.session.execute(
        text(f"{PRODUCT_SELECT} AND p.id = :product_id"),
        {
            "business_id": shop["business_id"],
            "branch_id": branch_id,
            "product_id": product_id,
        },
    ).mappings().first()
    if not row:
        return _error("Product not found.", 404)
    return _public({"status": "success", "product": serialize_product(row)})


# ---------------------------------------------------------------------------
# Order placement
# ---------------------------------------------------------------------------

ORDER_ERROR_PATTERN = re.compile(r"ORDER: ([^\n]+)")
MAX_ORDER_ITEMS = 50
MAX_QUANTITY = Decimal("100000")


def normalize_phone(value):
    """Digits-only phone, Kenyan 07xx/01xx/+254 normalised to 254xxxxxxxxx.

    Returns None when the number cannot be a phone number.
    """
    if not isinstance(value, str):
        return None
    cleaned = re.sub(r"[\s().-]", "", value.strip())
    if cleaned.startswith("+"):
        cleaned = cleaned[1:]
    if not cleaned.isdigit():
        return None
    if cleaned.startswith("0") and len(cleaned) == 10:
        cleaned = "254" + cleaned[1:]
    return cleaned if 9 <= len(cleaned) <= 15 else None


def parse_quantity(value):
    if isinstance(value, bool) or value is None or value == "":
        return None
    try:
        quantity = Decimal(str(value).strip())
    except (InvalidOperation, ValueError, TypeError):
        return None
    if not quantity.is_finite() or quantity <= 0 or quantity > MAX_QUANTITY:
        return None
    if quantity.as_tuple().exponent < -3:
        return None
    return quantity


def validate_order(data, shop):
    """Return (order, error). Any price sent by the browser is ignored."""
    if not isinstance(data, dict):
        return None, "Send the order details."

    customer = data.get("customer")
    if not isinstance(customer, dict):
        return None, "Please provide your name and phone number."

    name = clean_text(customer.get("name"), 100)
    if not name:
        return None, "Please provide your name."

    phone = normalize_phone(customer.get("phone"))
    if not phone:
        return None, "Please enter a valid phone number."

    email = clean_text(customer.get("email"), 200)
    if email is False or (email and "@" not in email):
        return None, "Please enter a valid email address."

    order_type = data.get("order_type")
    if order_type not in ("pickup", "delivery"):
        return None, "Choose pickup or delivery."
    if order_type == "delivery" and not shop["delivery_enabled"]:
        return None, "This shop does not offer delivery."
    if order_type == "pickup" and not shop["pickup_enabled"]:
        return None, "This shop does not offer pickup."

    method = data.get("payment_method") or "cash"
    if method != "cash":
        return None, "Only pay on delivery or pickup is available right now."

    location = clean_text(data.get("delivery_location"), 300)
    city = clean_text(data.get("delivery_city"), 100)
    instructions = clean_text(data.get("delivery_instructions"), 300)
    notes = clean_text(data.get("notes"), 500)
    if False in (location, city, instructions, notes):
        return None, "One of the order details is too long."
    if order_type == "delivery" and not location:
        return None, "Please enter your delivery location."

    raw_items = data.get("items")
    if (
        not isinstance(raw_items, list)
        or not raw_items
        or len(raw_items) > MAX_ORDER_ITEMS
    ):
        return None, f"An order needs between 1 and {MAX_ORDER_ITEMS} products."

    items, seen = [], set()
    for raw in raw_items:
        if not isinstance(raw, dict):
            return None, "Your cart contains an invalid item."
        product_id = _uuid(raw.get("product_id"))
        quantity = parse_quantity(raw.get("quantity"))
        if not product_id or quantity is None:
            return None, "Your cart contains an invalid item or quantity."
        if product_id in seen:
            return None, "Each product can only appear once in an order."
        seen.add(product_id)
        items.append({"product_id": str(product_id), "quantity": str(quantity)})

    return {
        "customer_name": name,
        "customer_phone": phone,
        "customer_email": email,
        "fulfillment_type": order_type,
        "delivery_address": location if order_type == "delivery" else None,
        "delivery_city": city if order_type == "delivery" else None,
        "delivery_instructions": instructions,
        "customer_notes": notes,
        "items": items,
    }, None


def order_error_message(exc):
    """The customer-safe text of an 'ORDER: ...' database error, else None."""
    match = ORDER_ERROR_PATTERN.search(str(getattr(exc, "orig", exc)))
    return match.group(1).strip() if match else None


def _order_summary(order_id, business_id):
    header = db.session.execute(
        text("""
            SELECT id, order_number, order_status, payment_status,
                   fulfillment_type, subtotal, total_amount, customer_name,
                   customer_phone, customer_email, delivery_address, placed_at
            FROM public.online_orders
            WHERE id = :order_id AND business_id = :business_id
        """),
        {"order_id": order_id, "business_id": business_id},
    ).mappings().first()
    items = db.session.execute(
        text("""
            SELECT product_id, product_name, quantity, unit, unit_price, line_total
            FROM public.online_order_items
            WHERE order_id = :order_id AND business_id = :business_id
            ORDER BY product_name
        """),
        {"order_id": order_id, "business_id": business_id},
    ).mappings().all()

    return {
        "id": header["id"],
        "order_number": header["order_number"],
        "status": header["order_status"],
        "payment_status": header["payment_status"],
        "payment_method": "cash",
        "order_type": header["fulfillment_type"],
        "subtotal": header["subtotal"],
        "total": header["total_amount"],
        "customer_name": header["customer_name"],
        "customer_phone": header["customer_phone"],
        "customer_email": header["customer_email"],
        "delivery_location": header["delivery_address"],
        "placed_at": header["placed_at"],
        "items": [dict(item) for item in items],
    }


@storefront_bp.route("/api/storefront/<slug>/orders", methods=["POST"])
def place_storefront_order(slug):
    slug = normalize_slug(slug)
    shop, branch_id = _load_published_shop(slug) if slug else (None, None)
    if not shop:
        return _error("Shop not found.", 404)
    if branch_id is None:
        return _error("This shop is not taking orders right now.", 409)

    # A signed-in customer's order is linked to their account. A token that
    # is present but no longer valid is refused rather than quietly treated
    # as a guest, so the customer is asked to sign in again.
    account = None
    token = customer_auth.bearer_token(request)
    # With accounts switched off the shop ignores any old token: guest order.
    if token and shop.get("allow_customer_accounts") is not False:
        try:
            account = customer_auth.customer_for_token(token, shop["business_id"])
        finally:
            db.session.rollback()
        if account is None:
            return _error("Your session has expired. Please sign in again.", 401)
    if account is None and not shop["allow_guest_checkout"]:
        return _error("This shop requires you to sign in before ordering.", 401)

    order, problem = validate_order(request.get_json(silent=True), shop)
    if problem:
        return _error(problem)

    try:
        order_id = db.session.execute(
            text("""
                SELECT public.place_online_order(
                    :business_id, :branch_id, :customer_name, :customer_phone,
                    :customer_email, :fulfillment_type, :delivery_address,
                    :delivery_city, :delivery_instructions, :customer_notes,
                    CAST(:items AS jsonb)
                )
            """),
            {
                "business_id": shop["business_id"],
                "branch_id": branch_id,
                **{key: value for key, value in order.items() if key != "items"},
                "items": json.dumps(order["items"]),
            },
        ).scalar()
        if account:
            db.session.execute(
                text("""
                    UPDATE public.online_orders SET customer_id = :customer_id
                    WHERE id = :order_id AND business_id = :business_id
                """),
                {"customer_id": account["id"], "order_id": order_id,
                 "business_id": shop["business_id"]},
            )
        summary = _order_summary(order_id, shop["business_id"])
        db.session.commit()
    except Exception as exc:
        db.session.rollback()
        message = order_error_message(exc)
        if message:
            return _error(message, 409)
        logger.exception("Online order failed for shop %s.", slug)
        return _error("We could not place your order. Please try again.", 500)
    finally:
        db.session.remove()

    notify_new_order(shop, summary)

    response = jsonify(_json_safe({"status": "success", "order": summary}))
    response.status_code = 201
    response.headers["Cache-Control"] = "no-store"
    return response


# ---------------------------------------------------------------------------
# Owner settings
# ---------------------------------------------------------------------------

SETTINGS_COLUMNS = """
    business_id, store_name, store_description, logo_url, banner_url,
    primary_color, secondary_color, contact_phone, contact_email, slug,
    is_published, allow_guest_checkout, allow_customer_accounts,
    delivery_enabled, pickup_enabled,
    minimum_order_amount, fulfilment_branch_id
"""


def _check_business(business_id):
    if str(business_id) != str(g.business_id):
        return _error("Business access denied.", 403)
    return None


def _load_settings(business_id):
    row = db.session.execute(
        text(f"""
            SELECT {SETTINGS_COLUMNS}
            FROM public.storefront_settings
            WHERE business_id = :business_id
        """),
        {"business_id": business_id},
    ).mappings().first()
    return dict(row) if row else None


@storefront_bp.route("/api/businesses/<uuid:business_id>/storefront", methods=["GET"])
@business_permission_required("settings.view")
def get_storefront_settings(business_id):
    denied = _check_business(business_id)
    if denied:
        return denied
    settings = _load_settings(business_id)
    branches = db.session.execute(
        text("""
            SELECT id, name, is_main
            FROM public.branches
            WHERE business_id = :business_id AND is_active IS TRUE
            ORDER BY is_main DESC, name
        """),
        {"business_id": business_id},
    ).mappings().all()
    return jsonify(_json_safe({
        "status": "success",
        "settings": settings,
        "branches": [dict(b) for b in branches],
    })), 200


def validate_settings(data):
    """Return (changes, error). Only provided keys are validated."""
    changes = {}

    for key, maximum in (
        ("store_name", 120), ("store_description", 2000),
        ("logo_url", 500), ("banner_url", 500),
        ("contact_phone", 40), ("contact_email", 200),
    ):
        if key in data:
            value = clean_text(data[key], maximum)
            if value is False:
                return None, f"{key} is invalid or too long."
            if key.endswith("_url") and value and not re.match(r"^https://", value):
                return None, f"{key} must be an https:// link."
            if key == "contact_email" and value and "@" not in value:
                return None, "contact_email is invalid."
            changes[key] = value

    if "slug" in data:
        slug = normalize_slug(data["slug"])
        if not slug:
            return None, (
                "Shop address must be 3-40 characters: lower-case letters, "
                "numbers and hyphens, not starting or ending with a hyphen."
            )
        changes["slug"] = slug

    for key in ("primary_color", "secondary_color"):
        if key in data:
            value = data[key]
            if not isinstance(value, str) or not COLOR_PATTERN.match(value.strip()):
                return None, f"{key} must look like #1a2b3c."
            changes[key] = value.strip().lower()

    for key in ("is_published", "allow_guest_checkout", "allow_customer_accounts",
                "delivery_enabled", "pickup_enabled"):
        if key in data:
            if not isinstance(data[key], bool):
                return None, f"{key} must be true or false."
            changes[key] = data[key]

    if "minimum_order_amount" in data:
        amount = parse_money(data["minimum_order_amount"])
        if amount is None:
            return None, "minimum_order_amount must be 0 or more with at most 2 decimals."
        changes["minimum_order_amount"] = amount

    if "fulfilment_branch_id" in data:
        raw = data["fulfilment_branch_id"]
        if raw in (None, ""):
            changes["fulfilment_branch_id"] = None
        else:
            branch_uuid = _uuid(raw)
            if not branch_uuid:
                return None, "fulfilment_branch_id is invalid."
            changes["fulfilment_branch_id"] = branch_uuid

    return changes, None


def ordering_conflict(settings):
    """Message when no customer could order, else None."""
    if (
        settings.get("allow_customer_accounts") is False
        and settings.get("allow_guest_checkout") is False
    ):
        return (
            "Turn on checkout without an account or customer accounts: "
            "customers need at least one way to order."
        )
    return None


@storefront_bp.route("/api/businesses/<uuid:business_id>/storefront", methods=["PUT"])
@business_permission_required("settings.update")
def update_storefront_settings(business_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    data = request.get_json(silent=True)
    if not isinstance(data, dict) or not data:
        return _error("Send the settings to change.")

    changes, problem = validate_settings(data)
    if problem:
        return _error(problem)

    try:
        branch_uuid = changes.get("fulfilment_branch_id")
        if branch_uuid is not None:
            owns = db.session.execute(
                text("""
                    SELECT 1 FROM public.branches
                    WHERE id = :id AND business_id = :business_id
                      AND is_active IS TRUE
                """),
                {"id": branch_uuid, "business_id": business_id},
            ).first()
            if not owns:
                return _error("That branch does not exist or is inactive.", 404)

        current = _load_settings(business_id)
        merged = {**(current or {}), **changes}

        conflict = ordering_conflict(merged)
        if conflict:
            return _error(conflict)

        if merged.get("is_published"):
            if not merged.get("slug"):
                return _error("Set a shop address before publishing.")
            if _resolve_fulfilment_branch(
                business_id, merged.get("fulfilment_branch_id")
            ) is None:
                return _error(
                    "Choose an active online fulfilment branch before publishing."
                )

        if "slug" in changes:
            taken = db.session.execute(
                text("""
                    SELECT 1 FROM public.storefront_settings
                    WHERE lower(slug) = :slug AND business_id <> :business_id
                """),
                {"slug": changes["slug"], "business_id": business_id},
            ).first()
            if taken:
                return _error("That shop address is already taken.", 409)

        if current is None:
            columns = ["business_id", *changes.keys()]
            db.session.execute(
                text(
                    "INSERT INTO public.storefront_settings ("
                    + ", ".join(columns) + ") VALUES ("
                    + ", ".join(f":{c}" for c in columns) + ")"
                ),
                {"business_id": business_id, **changes},
            )
        else:
            assignments = ", ".join(f"{key} = :{key}" for key in changes)
            db.session.execute(
                text(
                    f"UPDATE public.storefront_settings SET {assignments}, "
                    "updated_at = NOW() WHERE business_id = :business_id"
                ),
                {"business_id": business_id, **changes},
            )

        settings = _load_settings(business_id)
        db.session.commit()
        return jsonify(_json_safe({"status": "success", "settings": settings})), 200

    except Exception:
        db.session.rollback()
        logger.exception("Storefront settings update failed for %s.", business_id)
        return _error("Unable to save the storefront settings.", 500)
    finally:
        db.session.remove()
