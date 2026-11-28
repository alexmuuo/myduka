from datetime import datetime, timezone
from decimal import Decimal
import uuid

from routes.pos_routes import _decimal, _json_safe, _uuid


def test_decimal_accepts_positive_quantities_with_supported_precision():
    assert _decimal("1") == Decimal("1")
    assert _decimal("2.125") == Decimal("2.125")


def test_decimal_rejects_invalid_or_unsupported_quantities():
    assert _decimal("0") is None
    assert _decimal("-1") is None
    assert _decimal("1.1234") is None
    assert _decimal("NaN") is None
    assert _decimal(True) is None
    assert _decimal(None) is None


def test_uuid_parser_rejects_invalid_values():
    value = uuid.uuid4()
    assert _uuid(str(value)) == value
    assert _uuid("not-a-uuid") is None
    assert _uuid(None) is None


def test_json_safe_converts_nested_database_values():
    value = uuid.uuid4()
    timestamp = datetime(2026, 11, 28, 9, 30, tzinfo=timezone.utc)

    converted = _json_safe({
        "id": value,
        "price": Decimal("12.50"),
        "created_at": timestamp,
        "items": [{"quantity": Decimal("2.000")}],
    })

    assert converted["id"] == str(value)
    assert converted["price"] == "12.50"
    assert converted["created_at"] == timestamp.isoformat()
    assert converted["items"][0]["quantity"] == "2.000"
