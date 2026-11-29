"""Storefront customer authentication.

A customer account belongs to one business shop (migration 0008). Customers do
not use Supabase Auth: the same person can hold a separate account at every
shop, so credentials live in public.customer_credentials and the backend signs
its own session tokens.

Tokens are signed with CUSTOMER_AUTH_SECRET (at least 32 characters). Without
it, accounts are switched off and every account endpoint answers 503; the
guest checkout keeps working. A token only works for the shop it was issued
for, expires after 30 days, and stops working as soon as the password changes
or the customer is deactivated.
"""
import hashlib
import hmac
import os

from itsdangerous import BadSignature, URLSafeTimedSerializer
from sqlalchemy import text
from werkzeug.security import check_password_hash, generate_password_hash

from extensions import db

TOKEN_SALT = "myduka-storefront-customer-v1"
TOKEN_MAX_AGE = 30 * 24 * 60 * 60
RESET_SALT = "myduka-storefront-customer-reset-v1"
RESET_MAX_AGE = 60 * 60
RESET_EMAIL_INTERVAL_MINUTES = 5
MIN_SECRET_LENGTH = 32

MIN_PASSWORD = 8
MAX_PASSWORD = 128
MAX_FAILED_LOGINS = 5
LOCK_MINUTES = 15

_dummy_hash = None


def _secret():
    return os.getenv("CUSTOMER_AUTH_SECRET", "")


def accounts_configured():
    return len(_secret()) >= MIN_SECRET_LENGTH


def _serializer():
    return URLSafeTimedSerializer(_secret(), salt=TOKEN_SALT)


def _reset_serializer():
    return URLSafeTimedSerializer(_secret(), salt=RESET_SALT)


def issue_reset_token(customer_id, business_id, password_hash):
    """One-hour password reset token. It carries the fingerprint of the current
    password, so it stops working the moment the password changes (single use)
    and it is signed with a different salt from session tokens."""
    return _reset_serializer().dumps(
        {
            "c": str(customer_id),
            "b": str(business_id),
            "p": password_fingerprint(password_hash),
        }
    )


def read_reset_token(token):
    """The reset token payload, or None if forged, malformed or expired."""
    if not accounts_configured() or not isinstance(token, str) or not token:
        return None
    try:
        payload = _reset_serializer().loads(token, max_age=RESET_MAX_AGE)
    except BadSignature:
        return None
    if not isinstance(payload, dict):
        return None
    if not all(isinstance(payload.get(key), str) for key in ("c", "b", "p")):
        return None
    return payload


def password_fingerprint(password_hash):
    """Short value stored in the token; changes whenever the password does."""
    return hashlib.sha256(str(password_hash).encode("utf-8")).hexdigest()[:16]


def issue_token(customer_id, business_id, password_hash):
    return _serializer().dumps(
        {
            "c": str(customer_id),
            "b": str(business_id),
            "p": password_fingerprint(password_hash),
        }
    )


def read_token(token):
    """The token payload, or None if it is forged, malformed or expired."""
    if not accounts_configured() or not isinstance(token, str) or not token:
        return None
    try:
        payload = _serializer().loads(token, max_age=TOKEN_MAX_AGE)
    except BadSignature:
        return None
    if not isinstance(payload, dict):
        return None
    if not all(isinstance(payload.get(key), str) for key in ("c", "b", "p")):
        return None
    return payload


def bearer_token(request):
    header = request.headers.get("Authorization", "")
    if header[:7].lower() != "bearer ":
        return None
    return header[7:].strip() or None


def customer_for_token(token, business_id):
    """The active customer a token belongs to at this shop, else None."""
    payload = read_token(token)
    if payload is None or payload["b"] != str(business_id):
        return None

    row = db.session.execute(
        text("""
            SELECT c.id, c.business_id, c.full_name, c.email, c.phone,
                   c.is_active, cr.password_hash
            FROM public.customers c
            JOIN public.customer_credentials cr
              ON cr.customer_id = c.id AND cr.business_id = c.business_id
            WHERE c.id = CAST(:customer_id AS uuid)
              AND c.business_id = :business_id
        """),
        {"customer_id": payload["c"], "business_id": business_id},
    ).mappings().first()

    if not row or row["is_active"] is False:
        return None
    if not hmac.compare_digest(
        password_fingerprint(row["password_hash"]), payload["p"]
    ):
        return None

    return {
        "id": row["id"],
        "business_id": row["business_id"],
        "name": row["full_name"],
        "email": row["email"],
        "phone": row["phone"],
        "password_hash": row["password_hash"],
    }


def public_customer(customer):
    return {
        "id": customer["id"],
        "name": customer["name"],
        "email": customer["email"],
        "phone": customer["phone"],
    }


def hash_password(password):
    return generate_password_hash(password)


def verify_password(password_hash, password):
    """Check a password. With no stored hash, still spend the same time."""
    global _dummy_hash
    if password_hash:
        return check_password_hash(password_hash, password)
    if _dummy_hash is None:
        _dummy_hash = generate_password_hash("not-a-real-password")
    check_password_hash(_dummy_hash, password)
    return False
