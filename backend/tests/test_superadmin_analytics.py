import os

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg://test:test@127.0.0.1:5432/myduka_test",
)
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_ANON_KEY", "test-anon-key")

from decimal import Decimal

import pytest

import superadmin_analytics as analytics
from app import app


@pytest.mark.parametrize("raw, expected", [
    (None, 6), ("", 6), ("abc", 6), ("0", 1), ("-4", 1), ("3", 3),
    ("12", 12), ("24", 24), ("25", 24), ("999", 24), (7, 7),
])
def test_months_are_clamped(raw, expected):
    assert analytics.parse_months(raw) == expected


class _Result:
    def __init__(self, rows):
        self.rows = rows

    def mappings(self):
        return self

    def first(self):
        return self.rows[0] if self.rows else None

    def all(self):
        return self.rows


class _Session:
    def __init__(self):
        self.calls = []

    def execute(self, statement, params=None):
        sql = " ".join(str(statement).split())
        self.calls.append((sql, params or {}))
        if "AS businesses_selling_30d" in sql:
            return _Result([{"businesses": 3, "pos_revenue": Decimal("840.00"),
                             "online_revenue": Decimal("240.00")}])
        if "generate_series" in sql:
            return _Result([{"month": "2026-11", "pos_revenue": Decimal("840.00")}])
        if "LEFT JOIN" in sql:
            return _Result([{"name": "Smoke", "revenue": Decimal("1080.00")}])
        if "GROUP BY order_status" in sql:
            return _Result([{"status": "confirmed", "orders": 1}])
        if "FROM public.subscriptions" in sql:
            return _Result([{"plan": "free", "status": "trial", "businesses": 2}])
        raise AssertionError(f"unexpected SQL: {sql}")


def test_fetch_analytics_returns_every_section_with_total_revenue():
    session = _Session()
    payload = analytics.fetch_analytics(session, "3")
    assert payload["months"] == 3
    assert payload["totals"]["revenue"] == Decimal("1080.00")
    assert payload["monthly"][0]["month"] == "2026-11"
    assert payload["top_businesses"][0]["name"] == "Smoke"
    assert payload["online_orders_by_status"][0]["status"] == "confirmed"
    assert payload["subscriptions"][0]["plan"] == "free"
    by_sql = {sql: params for sql, params in session.calls}
    assert any(p == {"months": 3} for p in by_sql.values())
    assert any(p == {"limit": analytics.TOP_LIMIT} for p in by_sql.values())


def test_sales_definitions_exclude_voided_pending_and_cancelled():
    for statement in (analytics.TOTALS_SQL, analytics.MONTHLY_SQL,
                      analytics.TOP_BUSINESSES_SQL):
        sql = str(statement)
        assert "status = 'completed'" in sql
        for counted in analytics.ONLINE_SALE_STATUSES:
            assert f"'{counted}'" in sql
        assert "'cancelled'" not in sql
    # Only the pending-orders counter in the totals may mention pending.
    for statement in (analytics.MONTHLY_SQL, analytics.TOP_BUSINESSES_SQL):
        assert "'pending'" not in str(statement)


def test_analytics_endpoint_needs_a_platform_admin_token():
    client = app.test_client()
    assert client.get("/api/superadmin/analytics").status_code == 401
