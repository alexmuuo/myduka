import os

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg://test:test@127.0.0.1:5432/myduka_test",
)
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_ANON_KEY", "test-anon-key")

import superadmin_business_detail as sbd
from app import app

BUSINESS = "99999999-0000-0000-0000-000000000b01"


class _Result:
    def __init__(self, rows=None):
        self.rows = rows or []

    def mappings(self):
        return self

    def first(self):
        return self.rows[0] if self.rows else None

    def all(self):
        return self.rows


class _Session:
    def __init__(self, *handlers):
        self.handlers = list(handlers)
        self.calls = []

    def execute(self, statement, params=None):
        sql = " ".join(str(statement).split())
        self.calls.append((sql, params or {}))
        for fragment, result in self.handlers:
            if fragment in sql:
                return result
        raise AssertionError(f"unexpected SQL: {sql}")


def test_missing_business_returns_none_without_more_queries():
    session = _Session(("FROM public.businesses b", _Result([])))
    assert sbd.fetch_business_detail(session, BUSINESS) is None
    assert len(session.calls) == 1


def test_detail_combines_every_section_and_sums_revenue():
    session = _Session(
        ("FROM public.businesses b", _Result([{"id": BUSINESS, "name": "Acme"}])),
        ("FROM public.subscriptions", _Result([{"plan": "free", "status": "trial"}])),
        ("FROM public.branches", _Result([{"id": "br1", "name": "Main"}])),
        ("FROM public.business_members m", _Result([{"user_id": "u1", "role": "owner"}])),
        ("AS products", _Result([{"products": 3, "pos_revenue_30d": 100, "online_revenue_30d": 50}])),
        ("FROM public.business_audit_logs l", _Result([{"id": "l1"}])),
    )
    out = sbd.fetch_business_detail(session, BUSINESS)
    assert out["business"]["name"] == "Acme"
    assert out["subscription"] == {"plan": "free", "status": "trial"}
    assert out["branches"] == [{"id": "br1", "name": "Main"}]
    assert out["members"][0]["role"] == "owner"
    assert out["stats"]["revenue_30d"] == 150
    assert out["logs"] == [{"id": "l1"}]
    limits = [p for sql, p in session.calls if "business_audit_logs" in sql]
    assert limits[0]["limit"] == sbd.RECENT_LOG_LIMIT


def test_detail_without_subscription_is_null():
    session = _Session(
        ("FROM public.businesses b", _Result([{"id": BUSINESS}])),
        ("FROM public.subscriptions", _Result([])),
        ("FROM public.branches", _Result([])),
        ("FROM public.business_members m", _Result([])),
        ("AS products", _Result([{}])),
        ("FROM public.business_audit_logs l", _Result([])),
    )
    assert sbd.fetch_business_detail(session, BUSINESS)["subscription"] is None


def test_detail_endpoint_needs_a_platform_admin_token():
    assert app.test_client().get(f"/api/superadmin/businesses/{BUSINESS}").status_code == 401
