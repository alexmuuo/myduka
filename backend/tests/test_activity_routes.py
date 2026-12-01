import os
import uuid
from datetime import datetime

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg://test:test@127.0.0.1:5432/myduka_test",
)
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_ANON_KEY", "test-anon-key")

import pytest
from werkzeug.datastructures import MultiDict

import routes.activity_routes as activity
from app import app

BUSINESS = str(uuid.uuid4())
BASE = f"/api/businesses/{BUSINESS}"

ROUTES = [
    "/api/businesses/<uuid:business_id>/inventory/movements",
    "/api/businesses/<uuid:business_id>/payments",
    "/api/businesses/<uuid:business_id>/subscription",
]


def test_activity_routes_are_registered_as_get_only():
    rules = {}
    for rule in app.url_map.iter_rules():
        rules.setdefault(rule.rule, set()).update(rule.methods)

    for route in ROUTES:
        assert "GET" in rules[route]
        assert not ({"POST", "PUT", "PATCH", "DELETE"} & rules[route])


@pytest.mark.parametrize(
    "path", ["/inventory/movements", "/payments", "/subscription"]
)
def test_activity_routes_require_sign_in(path):
    assert app.test_client().get(BASE + path).status_code == 401


def test_page_clamps_limit_and_offset():
    assert activity._page(MultiDict()) == (50, 0)
    assert activity._page(MultiDict({"limit": "500"})) == (200, 0)
    assert activity._page(MultiDict({"limit": "0"})) == (1, 0)
    assert activity._page(MultiDict({"limit": "-5", "offset": "-9"})) == (1, 0)
    assert activity._page(MultiDict({"limit": "abc", "offset": "x"})) == (50, 0)
    assert activity._page(MultiDict({"limit": "25", "offset": "75"})) == (25, 75)


def test_parse_uuid_accepts_absent_and_rejects_garbage():
    value = uuid.uuid4()

    assert activity._parse_uuid(None) == (None, True)
    assert activity._parse_uuid("") == (None, True)
    assert activity._parse_uuid("all") == (None, True)
    assert activity._parse_uuid(str(value)) == (value, True)
    assert activity._parse_uuid("not-a-uuid") == (None, False)
    assert activity._parse_uuid("1; DROP TABLE x") == (None, False)


def test_parse_moment_handles_dates_zulu_and_garbage():
    assert activity._parse_moment(None) == (None, True)
    assert activity._parse_moment("") == (None, True)

    value, ok = activity._parse_moment("2026-12-01")
    assert ok and value == datetime(2026, 12, 1)

    value, ok = activity._parse_moment("2026-11-30T21:00:00.000Z")
    assert ok and value.utcoffset().total_seconds() == 0

    assert activity._parse_moment("yesterday") == (None, False)
    assert activity._parse_moment("2026-13-45") == (None, False)


def test_movement_type_and_method_pattern_blocks_injection():
    assert activity.MOVEMENT_TYPE.match("stock_in")
    assert activity.MOVEMENT_TYPE.match("mpesa")
    assert not activity.MOVEMENT_TYPE.match("Stock-In")
    assert not activity.MOVEMENT_TYPE.match("a" * 41)
    assert not activity.MOVEMENT_TYPE.match("x'; --")


def test_payments_query_is_scoped_to_one_business_in_both_branches():
    # Both halves of the UNION must be limited to the signed-in business.
    assert activity.PAYMENTS_CTE.count("business_id = :business_id") >= 2
    assert "pos_sale_payments" in activity.PAYMENTS_CTE
    assert "online_order_payments" in activity.PAYMENTS_CTE


def test_json_safe_converts_database_types():
    import decimal

    safe = activity._json_safe(
        {
            "amount": decimal.Decimal("12.50"),
            "id": uuid.UUID(int=1),
            "at": datetime(2026, 12, 1, 8, 30),
            "rows": [decimal.Decimal("1")],
        }
    )

    assert safe == {
        "amount": "12.50",
        "id": str(uuid.UUID(int=1)),
        "at": "2026-12-01T08:30:00",
        "rows": ["1"],
    }
