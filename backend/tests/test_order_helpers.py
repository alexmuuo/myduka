from datetime import datetime, timezone
from decimal import Decimal
import uuid

from routes.business_order_routes import _json_safe


def test_order_json_safe_converts_nested_database_values():
    order_id = uuid.uuid4()
    created_at = datetime(2026, 11, 28, 12, 0, tzinfo=timezone.utc)

    value = _json_safe({
        "id": order_id,
        "total_amount": Decimal("1499.50"),
        "placed_at": created_at,
        "items": [{"quantity": Decimal("2.000")}],
    })

    assert value["id"] == str(order_id)
    assert value["total_amount"] == "1499.50"
    assert value["placed_at"] == created_at.isoformat()
    assert value["items"][0]["quantity"] == "2.000"
