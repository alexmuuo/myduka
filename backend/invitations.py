"""
Invitation token and expiry helpers.

Plain Python only (no Flask, no SQLAlchemy) so it can be unit tested on
its own.

Security model
--------------
* A token is 32 random bytes from the operating system (secrets).
* Only its SHA-256 hash is stored in the database. A database leak
  therefore does not hand out working invitation links.
* Tokens are compared in constant time.
* The token travels only in the invitation link (inside the URL fragment,
  which browsers never send to a server) and in the request body when the
  invitation is accepted.
"""

import hashlib
import hmac
import os
import secrets

from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode


DEFAULT_INVITATION_DAYS = 7
MAX_INVITATION_DAYS = 30


def invitation_lifetime():
    """
    How long a new invitation stays valid.

    Configurable with INVITATION_TTL_DAYS (1 to 30), default 7.
    """

    raw = os.getenv("INVITATION_TTL_DAYS", "")

    try:
        days = int(raw)
    except (TypeError, ValueError):
        days = DEFAULT_INVITATION_DAYS

    days = max(1, min(days, MAX_INVITATION_DAYS))

    return timedelta(days=days)


def utcnow():
    return datetime.now(timezone.utc)


def generate_token():
    return secrets.token_urlsafe(32)


def hash_token(token):
    if not isinstance(token, str):
        return ""

    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def token_matches(token, expected_hash):
    """Constant time comparison of a submitted token with a stored hash."""

    if not isinstance(token, str) or not token or not expected_hash:
        return False

    return hmac.compare_digest(
        hash_token(token),
        str(expected_hash)
    )


def is_expired(expires_at, now=None):
    """True when expires_at is in the past (naive values count as UTC)."""

    if expires_at is None:
        return True

    now = now or utcnow()

    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)

    return expires_at <= now


def build_accept_url(base_url, business_id, invitation_id, token):
    """
    Link for the invited person.

    The token is placed in the URL fragment so it is never sent to a
    web server, written to access logs or passed on in a Referer header.
    """

    query = urlencode({
        "business": str(business_id),
        "invitation": str(invitation_id),
    })

    return (
        f"{base_url.rstrip('/')}/accept-invitation?{query}"
        f"#token={token}"
    )


def build_invitation_email(
    business_name,
    role,
    accept_url,
    expires_at
):
    """Returns (subject, plain_text_body)."""

    expires_text = (
        expires_at.strftime("%d %b %Y")
        if expires_at else "soon"
    )

    subject = f"You have been invited to join {business_name} on MyDuka"

    body = (
        f"You have been invited to join {business_name} on MyDuka "
        f"as a {role}.\n\n"
        f"Open this link to accept the invitation:\n{accept_url}\n\n"
        f"The invitation expires on {expires_text}. "
        "You must sign in or create an account with this email address "
        "to accept it.\n\n"
        "If you were not expecting this invitation you can ignore "
        "this email.\n"
    )

    return subject, body
