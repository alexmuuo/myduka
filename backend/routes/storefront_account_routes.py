"""Storefront customer accounts.

Endpoints under /api/storefront/<slug>/account let a customer of one shop
register, sign in, keep a profile and saved addresses, and see their own
order history. Everything is scoped to the shop's business: an account made at
one shop does not exist at another, and a token only works at its own shop.

Passwords are stored only as salted hashes in public.customer_credentials.
After 5 wrong passwords an account is locked for 15 minutes. Login failures
never say whether the phone number or email exists.
"""
import hmac
import logging
import os
import re

from flask import Blueprint, jsonify, request
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

import customer_auth
import mailer
from extensions import db
from routes.storefront_routes import (
    _error,
    _json_safe,
    _load_published_shop,
    _order_summary,
    _uuid,
    clean_text,
    normalize_phone,
    normalize_slug,
    parse_page,
)

storefront_account_bp = Blueprint("storefront_account_bp", __name__)
logger = logging.getLogger("myduka.storefront.accounts")

EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MAX_ADDRESSES = 10
BAD_LOGIN = "Incorrect phone number, email or password."
DUPLICATE_ACCOUNT = (
    "An account with this phone number or email already exists. "
    "Please sign in instead."
)


# ---------------------------------------------------------------------------
# Validation (pure, unit-tested)
# ---------------------------------------------------------------------------

def normalize_email(value):
    """Lower-case email, None when blank, False when invalid."""
    email = clean_text(value, 200)
    if email is None:
        return None
    if email is False or not EMAIL_PATTERN.match(email):
        return False
    return email.lower()


def validate_password(value):
    """None when acceptable, else the message to show."""
    if not isinstance(value, str):
        return "Please enter a password."
    if len(value) < customer_auth.MIN_PASSWORD:
        return f"Your password must be at least {customer_auth.MIN_PASSWORD} characters."
    if len(value) > customer_auth.MAX_PASSWORD:
        return f"Your password must be at most {customer_auth.MAX_PASSWORD} characters."
    return None


def validate_registration(data):
    """Return (clean, error)."""
    if not isinstance(data, dict):
        return None, "Send your account details."

    name = clean_text(data.get("name"), 100)
    if not name:
        return None, "Please provide your name."

    phone = normalize_phone(data.get("phone"))
    if not phone:
        return None, "Please enter a valid phone number."

    email = normalize_email(data.get("email"))
    if email is False:
        return None, "Please enter a valid email address."

    problem = validate_password(data.get("password"))
    if problem:
        return None, problem

    return {
        "name": name,
        "phone": phone,
        "email": email,
        "password": data["password"],
    }, None


def validate_profile(data):
    """Return (clean, error) for a profile update (name and email only)."""
    if not isinstance(data, dict):
        return None, "Send your details."
    name = clean_text(data.get("name"), 100)
    if not name:
        return None, "Please provide your name."
    email = normalize_email(data.get("email"))
    if email is False:
        return None, "Please enter a valid email address."
    return {"name": name, "email": email}, None


def validate_address(data, customer):
    """Return (clean, error). Name and phone default to the account's."""
    if not isinstance(data, dict):
        return None, "Send the address details."

    recipient = clean_text(data.get("recipient_name"), 100)
    if recipient is False:
        return None, "The recipient name is too long."
    recipient = recipient or customer["name"]

    raw_phone = data.get("phone")
    if raw_phone in (None, ""):
        phone = customer["phone"]
    else:
        phone = normalize_phone(raw_phone)
        if not phone:
            return None, "Please enter a valid phone number for this address."

    line = clean_text(data.get("address_line"), 300)
    if not line:
        return None, "Please enter the address or delivery location."

    city = clean_text(data.get("city"), 100)
    county = clean_text(data.get("county"), 100)
    postal = clean_text(data.get("postal_code"), 20)
    instructions = clean_text(data.get("delivery_instructions"), 300)
    if False in (city, county, postal, instructions):
        return None, "One of the address details is too long."

    is_default = data.get("is_default", False)
    if not isinstance(is_default, bool):
        return None, "Say whether this is your default address."

    return {
        "recipient_name": recipient,
        "phone": phone,
        "address_line": line,
        "city": city,
        "county": county,
        "postal_code": postal,
        "delivery_instructions": instructions,
        "is_default": is_default,
    }, None


# ---------------------------------------------------------------------------
# Request plumbing
# ---------------------------------------------------------------------------

def _ok(payload, status=200):
    response = jsonify(_json_safe({"status": "success", **payload}))
    response.status_code = status
    response.headers["Cache-Control"] = "no-store"
    return response


def _fail(message, status=400):
    response, code = _error(message, status)
    response.headers["Cache-Control"] = "no-store"
    return response, code


def _shop_for(slug):
    """(shop, error response). Accounts need a published shop and a secret."""
    if not customer_auth.accounts_configured():
        return None, _fail("Customer accounts are not available yet.", 503)
    slug = normalize_slug(slug)
    shop, _branch = _load_published_shop(slug) if slug else (None, None)
    if not shop:
        return None, _fail("Shop not found.", 404)
    if shop.get("allow_customer_accounts") is False:
        return None, _fail("This shop does not use customer accounts.", 403)
    return shop, None


def _signed_in(slug):
    """(shop, customer, error response) for a signed-in customer."""
    shop, problem = _shop_for(slug)
    if problem:
        return None, None, problem
    token = customer_auth.bearer_token(request)
    customer = (
        customer_auth.customer_for_token(token, shop["business_id"])
        if token else None
    )
    if customer is None:
        return None, None, _fail("Please sign in to continue.", 401)
    return shop, customer, None


def _session_payload(customer, token):
    return {"token": token, "customer": customer_auth.public_customer(customer)}


def _finish(work):
    """Run work(); roll back and hide internals on any unexpected failure."""
    try:
        return work()
    except IntegrityError:
        db.session.rollback()
        return _fail(DUPLICATE_ACCOUNT, 409)
    except Exception:
        db.session.rollback()
        logger.exception("Customer account request failed.")
        return _fail("Something went wrong. Please try again.", 500)
    finally:
        db.session.remove()


# ---------------------------------------------------------------------------
# Register, sign in, profile
# ---------------------------------------------------------------------------

@storefront_account_bp.route("/api/storefront/<slug>/account/register", methods=["POST"])
def register(slug):
    shop, problem = _shop_for(slug)
    if problem:
        return problem
    clean, message = validate_registration(request.get_json(silent=True))
    if message:
        return _fail(message)

    def work():
        business_id = shop["business_id"]
        # Serialise sign-ups for the same phone so a double submit cannot
        # create two accounts; the unique indexes are the final backstop.
        db.session.execute(
            text("""
                SELECT pg_advisory_xact_lock(
                    hashtextextended(
                        'customer-account:' || CAST(:business_id AS text)
                        || ':' || CAST(:phone AS text), 0)
                )
            """),
            {"business_id": str(business_id), "phone": clean["phone"]},
        )
        exists = db.session.execute(
            text("""
                SELECT 1 FROM public.customer_credentials
                WHERE business_id = :business_id
                  AND (login_phone = :phone
                       OR (CAST(:email AS text) IS NOT NULL
                           AND login_email = CAST(:email AS text)))
            """),
            {"business_id": business_id, "phone": clean["phone"], "email": clean["email"]},
        ).first()
        if exists:
            db.session.rollback()
            return _fail(DUPLICATE_ACCOUNT, 409)

        customer_id = db.session.execute(
            text("""
                INSERT INTO public.customers (business_id, full_name, email, phone)
                VALUES (:business_id, :name, :email, :phone)
                RETURNING id
            """),
            {"business_id": business_id, "name": clean["name"],
             "email": clean["email"], "phone": clean["phone"]},
        ).scalar()
        password_hash = customer_auth.hash_password(clean["password"])
        db.session.execute(
            text("""
                INSERT INTO public.customer_credentials
                    (customer_id, business_id, login_phone, login_email, password_hash)
                VALUES (:customer_id, :business_id, :phone, :email, :password_hash)
            """),
            {"customer_id": customer_id, "business_id": business_id,
             "phone": clean["phone"], "email": clean["email"],
             "password_hash": password_hash},
        )
        db.session.commit()

        customer = {"id": customer_id, "name": clean["name"],
                    "email": clean["email"], "phone": clean["phone"]}
        token = customer_auth.issue_token(customer_id, business_id, password_hash)
        return _ok(_session_payload(customer, token), 201)

    return _finish(work)


@storefront_account_bp.route("/api/storefront/<slug>/account/login", methods=["POST"])
def login(slug):
    shop, problem = _shop_for(slug)
    if problem:
        return problem
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return _fail("Send your phone number or email and password.")
    identifier = data.get("identifier")
    password = data.get("password")
    if (
        not isinstance(identifier, str) or not identifier.strip()
        or not isinstance(password, str) or not password
        or len(identifier) > 200 or len(password) > customer_auth.MAX_PASSWORD
    ):
        return _fail("Enter your phone number or email and your password.")

    identifier = identifier.strip()
    if "@" in identifier:
        column, value = "login_email", identifier.lower()
    else:
        column, value = "login_phone", normalize_phone(identifier)

    def work():
        business_id = shop["business_id"]
        row = None
        if value:
            # `column` comes from the two fixed names above, never from input.
            row = db.session.execute(
                text(f"""
                    SELECT cr.customer_id, cr.password_hash,
                           (cr.locked_until IS NOT NULL
                            AND cr.locked_until > now()) AS is_locked,
                           c.full_name, c.email, c.phone, c.is_active
                    FROM public.customer_credentials cr
                    JOIN public.customers c
                      ON c.id = cr.customer_id AND c.business_id = cr.business_id
                    WHERE cr.business_id = :business_id AND cr.{column} = :value
                """),
                {"business_id": business_id, "value": value},
            ).mappings().first()

        if row and row["is_locked"]:
            return _fail(
                "Too many failed sign-in attempts. Please try again in a few minutes.",
                429,
            )

        valid = customer_auth.verify_password(
            row["password_hash"] if row else None, password
        )
        if not row or not valid:
            if row:
                db.session.execute(
                    text("""
                        UPDATE public.customer_credentials
                        SET failed_login_count = CASE
                                WHEN failed_login_count + 1 >= :max_failed THEN 0
                                ELSE failed_login_count + 1 END,
                            locked_until = CASE
                                WHEN failed_login_count + 1 >= :max_failed
                                THEN now() + (:lock_minutes * interval '1 minute')
                                ELSE locked_until END
                        WHERE customer_id = :customer_id AND business_id = :business_id
                    """),
                    {"max_failed": customer_auth.MAX_FAILED_LOGINS,
                     "lock_minutes": customer_auth.LOCK_MINUTES,
                     "customer_id": row["customer_id"], "business_id": business_id},
                )
                db.session.commit()
            return _fail(BAD_LOGIN, 401)

        if row["is_active"] is False:
            return _fail("This account is not active. Please contact the shop.", 403)

        db.session.execute(
            text("""
                UPDATE public.customer_credentials
                SET failed_login_count = 0, locked_until = NULL, last_login_at = now()
                WHERE customer_id = :customer_id AND business_id = :business_id
            """),
            {"customer_id": row["customer_id"], "business_id": business_id},
        )
        db.session.commit()

        customer = {"id": row["customer_id"], "name": row["full_name"],
                    "email": row["email"], "phone": row["phone"]}
        token = customer_auth.issue_token(
            row["customer_id"], business_id, row["password_hash"]
        )
        return _ok(_session_payload(customer, token))

    return _finish(work)


@storefront_account_bp.route("/api/storefront/<slug>/account/me", methods=["GET"])
def get_me(slug):
    _shop, customer, problem = _signed_in(slug)
    try:
        if problem:
            return problem
        return _ok({"customer": customer_auth.public_customer(customer)})
    finally:
        db.session.remove()


@storefront_account_bp.route("/api/storefront/<slug>/account/me", methods=["PUT"])
def update_me(slug):
    shop, customer, problem = _signed_in(slug)
    if problem:
        db.session.remove()
        return problem
    clean, message = validate_profile(request.get_json(silent=True))
    if message:
        db.session.remove()
        return _fail(message)

    def work():
        params = {"customer_id": customer["id"], "business_id": shop["business_id"],
                  "name": clean["name"], "email": clean["email"]}
        db.session.execute(
            text("""
                UPDATE public.customers
                SET full_name = :name, email = :email, updated_at = now()
                WHERE id = :customer_id AND business_id = :business_id
            """),
            params,
        )
        db.session.execute(
            text("""
                UPDATE public.customer_credentials SET login_email = :email
                WHERE customer_id = :customer_id AND business_id = :business_id
            """),
            params,
        )
        db.session.commit()
        updated = {**customer, "name": clean["name"], "email": clean["email"]}
        return _ok({"customer": customer_auth.public_customer(updated)})

    return _finish(work)


@storefront_account_bp.route("/api/storefront/<slug>/account/password", methods=["POST"])
def change_password(slug):
    shop, customer, problem = _signed_in(slug)
    if problem:
        db.session.remove()
        return problem
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        db.session.remove()
        return _fail("Send your current and new password.")
    current = data.get("current_password")
    if not isinstance(current, str) or not current:
        db.session.remove()
        return _fail("Please enter your current password.")
    message = validate_password(data.get("new_password"))
    if message:
        db.session.remove()
        return _fail(message)
    if not customer_auth.verify_password(customer["password_hash"], current):
        db.session.remove()
        return _fail("Your current password is not correct.", 403)

    def work():
        new_hash = customer_auth.hash_password(data["new_password"])
        db.session.execute(
            text("""
                UPDATE public.customer_credentials
                SET password_hash = :password_hash, password_changed_at = now(),
                    failed_login_count = 0, locked_until = NULL
                WHERE customer_id = :customer_id AND business_id = :business_id
            """),
            {"password_hash": new_hash, "customer_id": customer["id"],
             "business_id": shop["business_id"]},
        )
        db.session.commit()
        # Changing the password signs out every other device; this one gets a
        # fresh token so the customer stays signed in.
        token = customer_auth.issue_token(customer["id"], shop["business_id"], new_hash)
        return _ok(_session_payload(customer, token))

    return _finish(work)


# ---------------------------------------------------------------------------
# Forgotten password (by email)
# ---------------------------------------------------------------------------

RESET_SENT = (
    "If an account with that email address exists, we have sent a link to "
    "reset the password. The link works for one hour."
)


def _frontend_base():
    configured = os.getenv("FRONTEND_URL", "").strip()
    if configured:
        return configured.rstrip("/")
    return request.host_url.rstrip("/")


@storefront_account_bp.route(
    "/api/storefront/<slug>/account/password/forgot", methods=["POST"]
)
def forgot_password(slug):
    shop, problem = _shop_for(slug)
    if problem:
        return problem
    data = request.get_json(silent=True)
    email = normalize_email(data.get("email")) if isinstance(data, dict) else None
    if not email:
        return _fail("Enter the email address on your account.")

    def work():
        row = db.session.execute(
            text("""
                SELECT cr.customer_id, cr.password_hash, c.full_name, c.is_active
                FROM public.customer_credentials cr
                JOIN public.customers c
                  ON c.id = cr.customer_id AND c.business_id = cr.business_id
                WHERE cr.business_id = :business_id AND cr.login_email = :email
            """),
            {"business_id": shop["business_id"], "email": email},
        ).mappings().first()

        # The answer is the same whether or not the account exists, and
        # whether or not an email was held back by the throttle. The claim is
        # one atomic UPDATE, so parallel requests cannot all send an email.
        claimed = None
        if row and row["is_active"] is not False:
            claimed = db.session.execute(
                text("""
                    UPDATE public.customer_credentials
                    SET reset_requested_at = now()
                    WHERE customer_id = :customer_id AND business_id = :business_id
                      AND (reset_requested_at IS NULL
                           OR reset_requested_at <
                              now() - (:minutes * interval '1 minute'))
                    RETURNING customer_id
                """),
                {"customer_id": row["customer_id"],
                 "business_id": shop["business_id"],
                 "minutes": customer_auth.RESET_EMAIL_INTERVAL_MINUTES},
            ).mappings().first()
            db.session.commit()
        if claimed:
            token = customer_auth.issue_reset_token(
                row["customer_id"], shop["business_id"], row["password_hash"]
            )
            link = f"{_frontend_base()}/s/{normalize_slug(slug)}/account#reset={token}"
            shop_name = shop.get("store_name") or shop.get("business_name") or "the shop"
            sent, reason = mailer.send_email(
                email,
                f"Reset your password at {shop_name}",
                "Hello "
                f"{row['full_name'] or ''},\n\n"
                "Use this link to choose a new password. It works for one hour "
                "and only once:\n\n"
                f"{link}\n\n"
                "If you did not ask for this, ignore this email; your password "
                "stays the same.",
            )
            if not sent:
                logger.warning("Password reset email not sent: %s", reason)
        return _ok({"message": RESET_SENT})

    return _finish(work)


@storefront_account_bp.route(
    "/api/storefront/<slug>/account/password/reset", methods=["POST"]
)
def reset_password(slug):
    shop, problem = _shop_for(slug)
    if problem:
        return problem
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return _fail("Send the reset token and a new password.")
    message = validate_password(data.get("new_password"))
    if message:
        return _fail(message)
    bad_link = "This reset link is invalid or has expired. Please ask for a new one."
    payload = customer_auth.read_reset_token(data.get("token"))
    if payload is None or payload["b"] != str(shop["business_id"]):
        return _fail(bad_link, 400)

    def work():
        row = db.session.execute(
            text("""
                SELECT cr.password_hash, c.full_name, c.email, c.phone, c.is_active
                FROM public.customer_credentials cr
                JOIN public.customers c
                  ON c.id = cr.customer_id AND c.business_id = cr.business_id
                WHERE cr.customer_id = CAST(:customer_id AS uuid)
                  AND cr.business_id = :business_id
            """),
            {"customer_id": payload["c"], "business_id": shop["business_id"]},
        ).mappings().first()
        if (
            not row
            or row["is_active"] is False
            or not hmac.compare_digest(
                customer_auth.password_fingerprint(row["password_hash"]), payload["p"]
            )
        ):
            return _fail(bad_link, 400)

        new_hash = customer_auth.hash_password(data["new_password"])
        db.session.execute(
            text("""
                UPDATE public.customer_credentials
                SET password_hash = :password_hash, password_changed_at = now(),
                    failed_login_count = 0, locked_until = NULL
                WHERE customer_id = CAST(:customer_id AS uuid)
                  AND business_id = :business_id
            """),
            {"password_hash": new_hash, "customer_id": payload["c"],
             "business_id": shop["business_id"]},
        )
        db.session.commit()
        customer = {"id": payload["c"], "name": row["full_name"],
                    "email": row["email"], "phone": row["phone"]}
        token = customer_auth.issue_token(payload["c"], shop["business_id"], new_hash)
        return _ok(_session_payload(customer, token))

    return _finish(work)


# ---------------------------------------------------------------------------
# Saved addresses
# ---------------------------------------------------------------------------

ADDRESS_COLUMNS = """
    id, recipient_name, phone, address_line, city, county, postal_code,
    delivery_instructions, COALESCE(is_default, false) AS is_default
"""


def _list_addresses(customer_id, business_id):
    rows = db.session.execute(
        text(f"""
            SELECT {ADDRESS_COLUMNS}
            FROM public.customer_addresses
            WHERE customer_id = :customer_id AND business_id = :business_id
            ORDER BY is_default DESC NULLS LAST, created_at DESC
        """),
        {"customer_id": customer_id, "business_id": business_id},
    ).mappings().all()
    return [dict(row) for row in rows]


@storefront_account_bp.route("/api/storefront/<slug>/account/addresses", methods=["GET"])
def list_addresses(slug):
    shop, customer, problem = _signed_in(slug)
    try:
        if problem:
            return problem
        return _ok({"addresses": _list_addresses(customer["id"], shop["business_id"])})
    finally:
        db.session.remove()


@storefront_account_bp.route("/api/storefront/<slug>/account/addresses", methods=["POST"])
def create_address(slug):
    shop, customer, problem = _signed_in(slug)
    if problem:
        db.session.remove()
        return problem
    clean, message = validate_address(request.get_json(silent=True), customer)
    if message:
        db.session.remove()
        return _fail(message)

    def work():
        params = {"customer_id": customer["id"], "business_id": shop["business_id"]}
        # Lock the customer row so the 10-address limit and the single
        # default hold even when two requests arrive together.
        db.session.execute(
            text("""
                SELECT 1 FROM public.customers
                WHERE id = :customer_id AND business_id = :business_id FOR UPDATE
            """),
            params,
        )
        count = db.session.execute(
            text("""
                SELECT count(*) FROM public.customer_addresses
                WHERE customer_id = :customer_id AND business_id = :business_id
            """),
            params,
        ).scalar()
        if count >= MAX_ADDRESSES:
            db.session.rollback()
            return _fail(f"You can save up to {MAX_ADDRESSES} addresses.", 409)

        make_default = clean["is_default"] or count == 0
        if make_default:
            db.session.execute(
                text("""
                    UPDATE public.customer_addresses SET is_default = false
                    WHERE customer_id = :customer_id AND business_id = :business_id
                      AND is_default IS TRUE
                """),
                params,
            )
        address_id = db.session.execute(
            text("""
                INSERT INTO public.customer_addresses
                    (business_id, customer_id, recipient_name, phone, address_line,
                     city, county, postal_code, delivery_instructions, is_default)
                VALUES (:business_id, :customer_id, :recipient_name, :phone,
                        :address_line, :city, :county, :postal_code,
                        :delivery_instructions, :is_default)
                RETURNING id
            """),
            {**params, **{k: v for k, v in clean.items() if k != "is_default"},
             "is_default": make_default},
        ).scalar()
        db.session.commit()
        return _ok({"id": address_id,
                    "addresses": _list_addresses(customer["id"], shop["business_id"])}, 201)

    return _finish(work)


@storefront_account_bp.route(
    "/api/storefront/<slug>/account/addresses/<address_id>", methods=["PUT"]
)
def update_address(slug, address_id):
    shop, customer, problem = _signed_in(slug)
    if problem:
        db.session.remove()
        return problem
    address_uuid = _uuid(address_id)
    if not address_uuid:
        db.session.remove()
        return _fail("Address not found.", 404)
    clean, message = validate_address(request.get_json(silent=True), customer)
    if message:
        db.session.remove()
        return _fail(message)

    def work():
        params = {"customer_id": customer["id"], "business_id": shop["business_id"],
                  "address_id": str(address_uuid)}
        owned = db.session.execute(
            text("""
                SELECT is_default FROM public.customer_addresses
                WHERE id = CAST(:address_id AS uuid)
                  AND customer_id = :customer_id AND business_id = :business_id
                FOR UPDATE
            """),
            params,
        ).first()
        if not owned:
            db.session.rollback()
            return _fail("Address not found.", 404)

        # Unsetting the only default is not allowed: keep it as the default.
        make_default = clean["is_default"] or bool(owned[0])
        if make_default:
            db.session.execute(
                text("""
                    UPDATE public.customer_addresses SET is_default = false
                    WHERE customer_id = :customer_id AND business_id = :business_id
                      AND is_default IS TRUE AND id <> CAST(:address_id AS uuid)
                """),
                params,
            )
        db.session.execute(
            text("""
                UPDATE public.customer_addresses
                SET recipient_name = :recipient_name, phone = :phone,
                    address_line = :address_line, city = :city, county = :county,
                    postal_code = :postal_code,
                    delivery_instructions = :delivery_instructions,
                    is_default = :is_default
                WHERE id = CAST(:address_id AS uuid)
                  AND customer_id = :customer_id AND business_id = :business_id
            """),
            {**params, **{k: v for k, v in clean.items() if k != "is_default"},
             "is_default": make_default},
        )
        db.session.commit()
        return _ok({"addresses": _list_addresses(customer["id"], shop["business_id"])})

    return _finish(work)


@storefront_account_bp.route(
    "/api/storefront/<slug>/account/addresses/<address_id>", methods=["DELETE"]
)
def delete_address(slug, address_id):
    shop, customer, problem = _signed_in(slug)
    if problem:
        db.session.remove()
        return problem
    address_uuid = _uuid(address_id)
    if not address_uuid:
        db.session.remove()
        return _fail("Address not found.", 404)

    def work():
        params = {"customer_id": customer["id"], "business_id": shop["business_id"],
                  "address_id": str(address_uuid)}
        deleted = db.session.execute(
            text("""
                DELETE FROM public.customer_addresses
                WHERE id = CAST(:address_id AS uuid)
                  AND customer_id = :customer_id AND business_id = :business_id
                RETURNING is_default
            """),
            params,
        ).first()
        if not deleted:
            db.session.rollback()
            return _fail("Address not found.", 404)
        if deleted[0]:
            # Promote the newest remaining address so there is a default.
            db.session.execute(
                text("""
                    UPDATE public.customer_addresses SET is_default = true
                    WHERE id = (
                        SELECT id FROM public.customer_addresses
                        WHERE customer_id = :customer_id AND business_id = :business_id
                        ORDER BY created_at DESC LIMIT 1
                    )
                """),
                params,
            )
        db.session.commit()
        return _ok({"addresses": _list_addresses(customer["id"], shop["business_id"])})

    return _finish(work)


# ---------------------------------------------------------------------------
# Order history
# ---------------------------------------------------------------------------

@storefront_account_bp.route("/api/storefront/<slug>/account/orders", methods=["GET"])
def list_my_orders(slug):
    shop, customer, problem = _signed_in(slug)
    try:
        if problem:
            return problem
        limit, offset = parse_page(request.args)
        rows = db.session.execute(
            text("""
                SELECT id, order_number, order_status, payment_status,
                       fulfillment_type, total_amount, placed_at
                FROM public.online_orders
                WHERE business_id = :business_id AND customer_id = :customer_id
                ORDER BY placed_at DESC, id
                LIMIT :limit OFFSET :offset
            """),
            {"business_id": shop["business_id"], "customer_id": customer["id"],
             "limit": limit, "offset": offset},
        ).mappings().all()
        return _ok({"orders": [
            {
                "id": row["id"],
                "order_number": row["order_number"],
                "status": row["order_status"],
                "payment_status": row["payment_status"],
                "order_type": row["fulfillment_type"],
                "total": row["total_amount"],
                "placed_at": row["placed_at"],
            }
            for row in rows
        ]})
    finally:
        db.session.remove()


@storefront_account_bp.route(
    "/api/storefront/<slug>/account/orders/<order_id>", methods=["GET"]
)
def get_my_order(slug, order_id):
    shop, customer, problem = _signed_in(slug)
    try:
        if problem:
            return problem
        order_uuid = _uuid(order_id)
        if not order_uuid:
            return _fail("Order not found.", 404)
        owned = db.session.execute(
            text("""
                SELECT 1 FROM public.online_orders
                WHERE id = CAST(:order_id AS uuid)
                  AND business_id = :business_id AND customer_id = :customer_id
            """),
            {"order_id": str(order_uuid), "business_id": shop["business_id"],
             "customer_id": customer["id"]},
        ).first()
        if not owned:
            return _fail("Order not found.", 404)
        return _ok({"order": _order_summary(order_uuid, shop["business_id"])})
    finally:
        db.session.remove()
