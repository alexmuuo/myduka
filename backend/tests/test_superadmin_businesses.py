import json
import os

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg://test:test@127.0.0.1:5432/myduka_test",
)
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_ANON_KEY", "test-anon-key")

import pytest

import superadmin_businesses as sb
from app import app

BUSINESS = "99999999-0000-0000-0000-000000000b01"
ADMIN = "99999999-0000-0000-0000-0000000000aa"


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
    """Answers by a fragment of the SQL and records every call."""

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


@pytest.mark.parametrize("raw, expected", [
    (None, 1), ("", 1), ("x", 1), ("0", 1), ("-3", 1), ("2", 2), (5, 5),
])
def test_page_is_a_positive_whole_number(raw, expected):
    assert sb.parse_page(raw) == expected


@pytest.mark.parametrize("raw, expected", [
    (None, 20), ("abc", 20), ("0", 1), ("-5", 1), ("10", 10),
    ("50", 50), ("51", 50), ("1000", 50),
])
def test_per_page_is_clamped(raw, expected):
    assert sb.parse_per_page(raw) == expected


@pytest.mark.parametrize("raw, expected", [
    (None, "all"), ("", "all"), ("ACTIVE", "active"), (" suspended ", "suspended"),
    ("deleted", "all"), ("1; drop table x", "all"),
])
def test_status_filter_only_accepts_known_values(raw, expected):
    assert sb.parse_status(raw) == expected


def test_search_is_trimmed_and_wildcards_are_literal():
    assert sb.clean_search("  maize   shop ") == "maize shop"
    assert len(sb.clean_search("x" * 500)) == 100
    assert sb.like_pattern("50%_off\\") == "%50\\%\\_off\\\\%"
    assert sb.like_pattern("") == "%%"


def test_list_businesses_passes_filters_and_strips_the_total_column():
    rows = [
        {"id": BUSINESS, "name": "Agro", "total": 41},
        {"id": "2", "name": "Beta", "total": 41},
    ]
    session = _Session(("FROM public.businesses b", _Result(rows)))
    payload = sb.list_businesses(session, search=" agro ", status="Active", page="3", per_page="10")
    assert payload["total"] == 41 and payload["page"] == 3 and payload["per_page"] == 10
    assert all("total" not in b for b in payload["businesses"])
    params = session.calls[0][1]
    assert params == {
        "search": "agro", "pattern": "%agro%", "status": "active",
        "limit": 10, "offset": 20,
    }


def test_list_businesses_with_no_rows_reports_zero():
    session = _Session(("FROM public.businesses b", _Result([])))
    payload = sb.list_businesses(session)
    assert payload == {"businesses": [], "total": 0, "page": 1, "per_page": 20}


def test_suspend_writes_the_change_and_an_audit_entry():
    session = _Session(
        ("FOR UPDATE", _Result([{"id": BUSINESS, "name": "Agro", "is_active": True}])),
        ("UPDATE public.businesses", _Result()),
        ("INSERT INTO public.business_audit_logs", _Result()),
    )
    business, changed = sb.set_business_active(session, BUSINESS, False, ADMIN)
    assert changed and business["is_active"] is False
    assert session.ran("UPDATE public.businesses")[0]["is_active"] is False
    audit = session.ran("INSERT INTO public.business_audit_logs")[0]
    assert audit["action"] == "business_suspended" and audit["user_id"] == ADMIN
    assert json.loads(audit["old_values"]) == {"is_active": True}
    assert json.loads(audit["new_values"]) == {"is_active": False}


def test_reactivate_is_audited_as_reactivated():
    session = _Session(
        ("FOR UPDATE", _Result([{"id": BUSINESS, "name": "Agro", "is_active": False}])),
        ("UPDATE public.businesses", _Result()),
        ("INSERT INTO public.business_audit_logs", _Result()),
    )
    _business, changed = sb.set_business_active(session, BUSINESS, True, ADMIN)
    assert changed
    assert session.ran("INSERT INTO public.business_audit_logs")[0]["action"] == "business_reactivated"


def test_setting_the_state_it_already_has_changes_nothing():
    session = _Session(
        ("FOR UPDATE", _Result([{"id": BUSINESS, "name": "Agro", "is_active": True}])),
    )
    business, changed = sb.set_business_active(session, BUSINESS, True, ADMIN)
    assert business["is_active"] is True and changed is False
    assert not session.ran("UPDATE public.businesses")
    assert not session.ran("INSERT INTO public.business_audit_logs")


def test_unknown_business_is_reported_missing():
    session = _Session(("FOR UPDATE", _Result([])))
    assert sb.set_business_active(session, BUSINESS, False, ADMIN) == (None, False)


def test_business_endpoints_need_a_platform_admin_token():
    client = app.test_client()
    assert client.get("/api/superadmin/businesses").status_code == 401
    assert client.patch(
        f"/api/superadmin/businesses/{BUSINESS}", json={"is_active": False}
    ).status_code == 401
