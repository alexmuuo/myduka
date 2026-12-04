"""Delivery person (courier) details recorded on a delivery order. Pure validation."""
import re

PHONE_PATTERN = re.compile(r"^\+?[0-9][0-9 ()-]{5,23}$")


def parse_courier(data):
    """Return (name, phone, error). Clearing both fields is allowed (name and phone None)."""
    if not isinstance(data, dict):
        return None, None, "Send the delivery person's name and phone."

    name = str(data.get("name") or "").strip()
    phone = str(data.get("phone") or "").strip()

    if not name and not phone:
        return None, None, None

    if not name:
        return None, None, "Enter the delivery person's name."
    if len(name) > 80:
        return None, None, "The name must be 80 characters or fewer."
    if not phone:
        return None, None, "Enter the delivery person's phone number so the customer can reach them."
    if not PHONE_PATTERN.match(phone):
        return None, None, "Enter a valid phone number, for example 0712 345 678."

    return name, phone, None
