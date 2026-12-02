import os

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg://test:test@127.0.0.1:5432/myduka_test",
)
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_ANON_KEY", "test-anon-key")

from datetime import datetime, timezone
from decimal import Decimal

import superadmin_platform as sp


class _Result:
    def __init__(self, rows=None):
        self.rows = rows or []

    def mappings(self):
        return self

    def all(self):
        return self.rows

    def first(self):
        return self.rows[0] if self.rows else None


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


# ---------------------------------------------------------------- plan input

def test_new_plan_normalises_values():
    fields, err = sp.parse_plan(
        {"code": " Starter ", "name": "  Starter   plan ", "price_monthly": "1500",
         "max_branches": "2", "max_staff": None, "trial_days": 7}, True)
    assert err is None
    assert fields["code"] == "starter" and fields["name"] == "Starter plan"
    assert fields["price_monthly"] == Decimal("1500.00")
    assert fields["max_branches"] == 2 and fields["max_staff"] is None
    assert fields["trial_days"] == 7


def test_new_plan_rejects_bad_input():
    for body, text in [
        ({"code": "Bad Code", "name": "x"}, "plan code"),
        ({"code": "ok", "name": ""}, "plan name"),
        ({"code": "ok", "name": "x", "price_monthly": -1}, "between 0"),
        ({"code": "ok", "name": "x", "price_monthly": "abc"}, "number"),
        ({"code": "ok", "name": "x", "price_monthly": True}, "number"),
        ({"code": "ok", "name": "x", "currency": "kes1"}, "currency"),
        ({"code": "ok", "name": "x", "max_staff": 0}, "between 1"),
        ({"code": "ok", "name": "x", "trial_days": 400}, "between 0"),
        ({"code": "ok", "name": "x", "max_branches": 1.5}, "whole number"),
        ({"code": "ok", "name": "x", "is_active": "yes"}, "true or false"),
        ("nope", "JSON"),
    ]:
        fields, err = sp.parse_plan(body, True)
        assert fields is None and text in err, (body, err)


def test_plan_update_only_returns_sent_keys_and_needs_something():
    fields, err = sp.parse_plan({"price_monthly": "99.5", "is_active": False}, False)
    assert err is None and fields == {"price_monthly": Decimal("99.50"), "is_active": False}
    fields, err = sp.parse_plan({}, False)
    assert fields is None and err == "Nothing to update."


def test_blank_description_clears_it():
    fields, _ = sp.parse_plan({"description": "   "}, False)
    assert fields == {"description": None}


# ------------------------------------------------------------- settings input

def test_settings_validation():
    ok, err = sp.parse_settings({"registrations_open": False, "default_trial_days": "30",
                                 "support_email": " help@shop.co ", "support_phone": "0700"})
    assert err is None
    assert ok == {"registrations_open": False, "default_trial_days": 30,
                  "support_email": "help@shop.co", "support_phone": "0700"}
    assert sp.parse_settings({"support_email": ""})[0] == {"support_email": ""}
    for body, text in [
        ({"registrations_open": "no"}, "true or false"),
        ({"default_trial_days": -1}, "between 0"),
        ({"support_email": "nope"}, "valid support email"),
        ({"support_phone": "1" * 31}, "too long"),
        ({"secret": 1}, "Unknown setting"),
        ({}, "Nothing to update"),
    ]:
        fields, err = sp.parse_settings(body)
        assert fields is None and text in err, (body, err)


# ------------------------------------------------------ subscription changes

def test_subscription_input():
    ok, err = sp.parse_subscription_change(
        {"plan": "Starter", "status": "active", "trial_ends_at": None,
         "current_period_end": "2027-01-31"})
    assert err is None
    assert ok["plan"] == "starter" and ok["status"] == "active"
    assert ok["trial_ends_at"] is None
    assert ok["current_period_end"] == datetime(2027, 1, 31, tzinfo=timezone.utc)
    for body, text in [
        ({"status": "paid"}, "valid subscription status"),
        ({"plan": ""}, "Choose a plan"),
        ({"trial_ends_at": "31/01/2027"}, "valid date"),
        ({}, "Nothing to update"),
    ]:
        fields, err = sp.parse_subscription_change(body)
        assert fields is None and text in err, (body, err)


CURRENT = {"id": "s1", "business_id": "b1", "plan": "free", "status": "trial",
           "trial_ends_at": None, "current_period_end": None}


def test_change_subscription_updates_and_audits():
    session = _Session(
        ("FROM public.subscriptions s", _Result([CURRENT])),
        ("FROM public.plans WHERE code", _Result([{"code": "starter", "is_active": True}])),
        ("UPDATE public.subscriptions", _Result()),
        ("INSERT INTO public.business_audit_logs", _Result()),
    )
    sub, err = sp.change_subscription(session, "b1", {"plan": "starter", "status": "active"}, "admin")
    assert err is None and sub["plan"] == "starter" and sub["status"] == "active"
    update = session.ran("UPDATE public.subscriptions")[0]
    assert update["plan"] == "starter" and update["business_id"] == "b1"
    audit = session.ran("INSERT INTO public.business_audit_logs")[0]
    assert audit["action"] == "subscription_updated" and audit["business_id"] == "b1"
    assert '"plan": "free"' in audit["old_values"] and '"plan": "starter"' in audit["new_values"]


def test_change_subscription_refuses_inactive_or_unknown_plan():
    for plan_row, text in [(None, "does not exist"),
                           ({"code": "old", "is_active": False}, "switched off")]:
        session = _Session(
            ("FROM public.subscriptions s", _Result([CURRENT])),
            ("FROM public.plans WHERE code", _Result([plan_row] if plan_row else [])),
        )
        sub, err = sp.change_subscription(session, "b1", {"plan": "old"}, "admin")
        assert text in err
        assert not session.ran("UPDATE public.subscriptions")


def test_change_subscription_with_no_difference_writes_nothing():
    session = _Session(("FROM public.subscriptions s", _Result([CURRENT])))
    sub, err = sp.change_subscription(session, "b1", {"status": "trial"}, "admin")
    assert err is None and sub["status"] == "trial"
    assert len(session.calls) == 1


def test_change_subscription_missing():
    session = _Session(("FROM public.subscriptions s", _Result([])))
    assert sp.change_subscription(session, "b1", {"status": "active"}, "admin") == (None, None)


# --------------------------------------------------------------------- plans

def test_free_plan_cannot_be_switched_off():
    session = _Session(("FROM public.plans WHERE code", _Result([{"code": "free", "is_active": True}])))
    found, err = sp.update_plan(session, "free", {"is_active": False}, "admin")
    assert found and "cannot be switched off" in err
    assert not session.ran("UPDATE public.plans")


def test_update_plan_writes_only_known_columns_and_audits():
    session = _Session(
        ("FROM public.plans WHERE code", _Result([{"code": "starter", "is_active": True}])),
        ("UPDATE public.plans", _Result()),
        ("INSERT INTO public.business_audit_logs", _Result()),
    )
    found, err = sp.update_plan(session, "starter", {"name": "Starter+", "code": "hack"}, "admin")
    assert found and err is None
    sql = [s for s, _ in session.calls if s.startswith("UPDATE public.plans")][0]
    assert "name = :name" in sql and "code = :code WHERE" not in sql.replace("WHERE code = :code", "")
    assert session.ran("UPDATE public.plans")[0]["code"] == "starter"


def test_create_plan_duplicate_code():
    session = _Session(("FROM public.plans WHERE code", _Result([{"code": "starter", "is_active": True}])))
    code, err = sp.create_plan(session, {"code": "starter", "name": "x"}, "admin")
    assert code is None and "already exists" in err


# ----------------------------------------------------------------- settings

def test_settings_fall_back_to_defaults_and_read_stored_values():
    session = _Session(("FROM public.platform_settings", _Result([
        {"key": "registrations_open", "value": False},
        {"key": "support_email", "value": "a@b.co"},
        {"key": "ignored", "value": 1},
    ])))
    values = sp.read_settings(session)
    assert values["registrations_open"] is False and values["support_email"] == "a@b.co"
    assert values["default_trial_days"] == 14 and "ignored" not in values


def test_registrations_open_logic():
    class Row(list):
        pass
    assert sp.registrations_open(_Session(("platform_settings", _Result()))) is True

    class One:
        def __init__(self, v): self.v = v
        def first(self): return (self.v,)
    assert sp.registrations_open(_Session(("platform_settings", One(False)))) is False
    assert sp.registrations_open(_Session(("platform_settings", One(True)))) is True


# ------------------------------------------------------------- plan limits

class _Scalar(_Result):
    def __init__(self, value):
        super().__init__([])
        self.value = value

    def scalar(self):
        return self.value


def test_limit_message_blocks_at_the_limit():
    plan = {"name": "Starter", "max_branches": 2, "max_staff": None, "max_products": None}
    session = _Session(
        ("FROM public.subscriptions s", _Result([plan])),
        ("FROM public.branches", _Scalar(2)),
    )
    message = sp.limit_message(session, "b1", "branches")
    assert "Starter plan allows 2 branches" in message


def test_limit_message_allows_when_room_or_unlimited_or_no_plan():
    plan = {"name": "Starter", "max_branches": 2, "max_staff": None, "max_products": None}
    room = _Session(("FROM public.subscriptions s", _Result([plan])),
                    ("FROM public.branches", _Scalar(1)))
    assert sp.limit_message(room, "b1", "branches") is None
    unlimited = _Session(("FROM public.subscriptions s", _Result([plan])))
    assert sp.limit_message(unlimited, "b1", "staff") is None
    assert len(unlimited.calls) == 1  # no count query needed
    no_plan = _Session(("FROM public.subscriptions s", _Result([])))
    assert sp.limit_message(no_plan, "b1", "products") is None


def test_staff_limit_counts_members_and_pending_invitations():
    plan = {"name": "Tiny", "max_branches": None, "max_staff": 3, "max_products": None}
    session = _Session(
        ("FROM public.subscriptions s", _Result([plan])),
        ("business_invitations", _Scalar(3)),
    )
    assert "3 staff members" in sp.limit_message(session, "b1", "staff")
    sql = session.calls[1][0]
    assert "role <> 'owner'" in sql and "status = 'pending'" in sql
