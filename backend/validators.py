"""
Small input validation helpers shared by the Phase 2 routes.

Plain Python only (no Flask, no SQLAlchemy) so they can be unit tested
on their own. Every helper raises ValidationError with a message that is
safe to show to the person using the app.
"""

import re

from uuid import UUID


class ValidationError(ValueError):
    """Raised when request data is invalid."""


EMAIL_PATTERN = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")
SLUG_PATTERN = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
PHONE_PATTERN = re.compile(r"[0-9+()\-.\s]{3,30}")


def _label(field):
    return str(field).replace("_", " ").capitalize()


def clean_text(value, field, max_length, required=False):
    """
    Trims text. Returns None for empty optional values.
    """

    if value is None:
        if required:
            raise ValidationError(f"{_label(field)} is required.")
        return None

    if not isinstance(value, str):
        raise ValidationError(f"{_label(field)} must be text.")

    value = value.strip()

    if not value:
        if required:
            raise ValidationError(f"{_label(field)} is required.")
        return None

    if len(value) > max_length:
        raise ValidationError(
            f"{_label(field)} cannot exceed {max_length} characters."
        )

    return value


def clean_email(value, field="email", required=True):
    value = clean_text(value, field, 254, required=required)

    if value is None:
        return None

    value = value.lower()

    if not EMAIL_PATTERN.fullmatch(value):
        raise ValidationError("Enter a valid email address.")

    return value


def clean_phone(value, field="phone"):
    value = clean_text(value, field, 30)

    if value is None:
        return None

    if not PHONE_PATTERN.fullmatch(value):
        raise ValidationError(
            f"{_label(field)} contains invalid characters."
        )

    return value


def clean_slug(value, field="slug"):
    value = clean_text(value, field, 60, required=True).lower()

    if not SLUG_PATTERN.fullmatch(value):
        raise ValidationError(
            "Use a valid lowercase slug with letters, "
            "numbers and hyphens."
        )

    return value


def clean_url(value, field, max_length=2048):
    value = clean_text(value, field, max_length)

    if value is None:
        return None

    if not re.match(r"^https?://\S+$", value, flags=re.IGNORECASE):
        raise ValidationError(
            f"{_label(field)} must start with http:// or https://."
        )

    return value


def clean_number(value, field, minimum, maximum):
    """Optional number inside [minimum, maximum]. None or "" -> None."""

    if value is None or value == "":
        return None

    if isinstance(value, bool):
        raise ValidationError(f"{_label(field)} must be a number.")

    try:
        number = float(value)
    except (TypeError, ValueError):
        raise ValidationError(f"{_label(field)} must be a number.")

    if number != number or not minimum <= number <= maximum:
        raise ValidationError(
            f"{_label(field)} must be between {minimum} and {maximum}."
        )

    return number


def require_bool(value, field):
    if not isinstance(value, bool):
        raise ValidationError(f"{field} must be true or false.")

    return value


def parse_uuid(value, field="id"):
    try:
        return UUID(str(value))
    except (ValueError, TypeError, AttributeError):
        raise ValidationError(f"{_label(field)} is invalid.")


def parse_uuid_list(value, field="branch_ids", allow_empty=False):
    """
    Parses a list of UUIDs, removing duplicates and keeping order.
    """

    if not isinstance(value, list):
        raise ValidationError(f"{_label(field)} must be a list.")

    if not value and not allow_empty:
        raise ValidationError(
            f"Select at least one entry for {_label(field).lower()}."
        )

    if len(value) > 200:
        raise ValidationError(f"{_label(field)} has too many entries.")

    parsed = []

    for item in value:
        try:
            parsed.append(UUID(str(item)))
        except (ValueError, TypeError, AttributeError):
            raise ValidationError(
                f"{_label(field)} contains an invalid ID."
            )

    return list(dict.fromkeys(parsed))
