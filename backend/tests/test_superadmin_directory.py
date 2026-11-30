import os

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg://test:test@127.0.0.1:5432/myduka_test",
)
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_ANON_KEY", "test-anon-key")

import pytest

import superadmin_directory as sd
from app import app


class _Result:
    def __init__(self, rows=None):
        self.rows = rows or []

    def mappings(self):
        return self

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

    def ran(self, fragment):
        return [p for sql, p in self.calls if fragment in sql]


def test_users_strip_total_and_escape_search():
    rows = [{"id": "u1", "email": "a@b.c", "total": 7}]
    session = _Session(("FROM public.profiles p", _Result(rows)))
    out = sd.list_users(session, search="  50%_off ", page="2", per_page="500")
    assert out["users"] == [{"id": "u1", "email": "a@b.c"}]
    assert out["total"] == 7 and out["page"] == 2 and out["per_page"] == 50
    params = session.ran("FROM public.profiles p")[0]
    assert params["search"] == "50%_off"
    assert params["pattern"] == "%50\\%\\_off%"
    assert params["offset"] == 50 and params["limit"] == 50


def test_users_with_no_rows_reports_zero():
    session = _Session(("FROM public.profiles p", _Result([])))
    out = sd.list_users(session)
    assert out["users"] == [] and out["total"] == 0 and out["page"] == 1


def test_subscriptions_lowercase_filters_and_include_summary():
    summary = [{"plan": "free", "status": "trial", "businesses": 2, "trials_ending_soon": 1}]
    session = _Session(
        ("FROM public.subscriptions s", _Result([{"id": "s1", "total": 1}])),
        ("GROUP BY 1, 2", _Result(summary)),
    )
    out = sd.list_subscriptions(session, status=" TRIAL ", plan="Free")
    assert out["subscriptions"] == [{"id": "s1"}]
    assert out["summary"] == summary
    params = session.ran("FROM public.subscriptions s")[0]
    assert params["status"] == "trial" and params["plan"] == "free"
    assert params["warning_days"] == sd.TRIAL_WARNING_DAYS


def test_audit_logs_filter_and_action_choices():
    session = _Session(
        ("FROM public.business_audit_logs l", _Result([{"id": "l1", "total": 3}])),
        ("SELECT DISTINCT action", _Result([{"action": "business_suspended"}])),
    )
    out = sd.list_audit_logs(session, action="business_suspended", search="acme")
    assert out["logs"] == [{"id": "l1"}]
    assert out["total"] == 3
    assert out["actions"] == ["business_suspended"]
    params = session.ran("FROM public.business_audit_logs l")[0]
    assert params["action"] == "business_suspended"
    assert params["pattern"] == "%acme%"


@pytest.mark.parametrize("path", [
    "/api/superadmin/users",
    "/api/superadmin/subscriptions",
    "/api/superadmin/audit-logs",
])
def test_directory_endpoints_need_a_platform_admin_token(path):
    assert app.test_client().get(path).status_code == 401
