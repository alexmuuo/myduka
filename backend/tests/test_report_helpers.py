from datetime import date, datetime, timezone
from decimal import Decimal
import uuid

from routes.report_routes import _json_safe


def test_report_json_safe_converts_database_aggregates():
    branch_id = uuid.uuid4()
    report_date = date(2026, 11, 28)
    generated_at = datetime(2026, 11, 28, 12, 30, tzinfo=timezone.utc)

    value = _json_safe({
        "branch_id": branch_id,
        "inventory_value": Decimal("123456.78"),
        "report_date": report_date,
        "generated_at": generated_at,
        "series": [{"revenue": Decimal("100.00")}],
    })

    assert value["branch_id"] == str(branch_id)
    assert value["inventory_value"] == "123456.78"
    assert value["report_date"] == report_date.isoformat()
    assert value["generated_at"] == generated_at.isoformat()
    assert value["series"][0]["revenue"] == "100.00"
