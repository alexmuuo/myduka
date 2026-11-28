from datetime import datetime, timezone
from decimal import Decimal
import uuid

from routes.business_customer_routes import _json_safe, _validate_payload


def test_customer_payload_requires_name_and_phone():
    payload, error = _validate_payload({"full_name": "", "phone": ""})
    assert payload is None
    assert error == "Customer name is required."


def test_customer_payload_normalizes_optional_fields_and_defaults():
    payload, error = _validate_payload({
        "full_name": "  Amina Wanjiku  ",
        "phone": " 0712 345 678 ",
        "email": "AMINA@example.com",
        "location": "Kisii",
        "customer_type": "business",
        "notes": "Preferred customer",
    })

    assert error is None
    assert payload["full_name"] == "Amina Wanjiku"
    assert payload["phone"] == "0712 345 678"
    assert payload["email"] == "amina@example.com"
    assert payload["location"] == "Kisii"
    assert payload["customer_type"] == "business"
    assert payload["is_active"] is True


def test_customer_payload_rejects_invalid_email_and_type():
    _, email_error = _validate_payload({
        "full_name": "Customer",
        "phone": "0712345678",
        "email": "not-an-email",
    })
    _, type_error = _validate_payload({
        "full_name": "Customer",
        "phone": "0712345678",
        "customer_type": "vip",
    })

    assert email_error == "Enter a valid email address."
    assert type_error == "Customer type must be individual or business."


def test_customer_payload_preserves_existing_fields_for_partial_update():
    existing = {
        "full_name": "Existing Customer",
        "phone": "0712345678",
        "email": "existing@example.com",
        "location": "Kisii",
        "customer_type": "individual",
        "notes": "Old note",
        "is_active": False,
    }

    payload, error = _validate_payload({"notes": "Updated note"}, existing)

    assert error is None
    assert payload["full_name"] == "Existing Customer"
    assert payload["phone"] == "0712345678"
    assert payload["is_active"] is False
    assert payload["notes"] == "Updated note"


def test_customer_json_safe_converts_database_values():
    customer_id = uuid.uuid4()
    created_at = datetime(2026, 11, 28, 10, 0, tzinfo=timezone.utc)

    value = _json_safe({
        "id": customer_id,
        "total_spent": Decimal("123.45"),
        "created_at": created_at,
    })

    assert value["id"] == str(customer_id)
    assert value["total_spent"] == "123.45"
    assert value["created_at"] == created_at.isoformat()
