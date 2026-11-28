import os
import uuid

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg://test:test@127.0.0.1:5432/myduka_test",
)
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_ANON_KEY", "test-anon-key")

import pytest
from flask import g

import routes.business_order_routes as orders
from app import app

BUSINESS = str(uuid.uuid4())
ORDER = str(uuid.uuid4())
BASE = f"/api/businesses/{BUSINESS}/orders/{ORDER}"


def test_fulfilment_routes_are_registered():
    routes = {
        (rule.rule, method)
        for rule in app.url_map.iter_rules()
        for method in rule.methods
    }
    for action in ("confirm", "status", "cancel", "payment"):
        assert (
            f"/api/businesses/<uuid:business_id>/orders/<uuid:order_id>/{action}",
            "POST",
        ) in routes


@pytest.mark.parametrize("action", ["confirm", "status", "cancel", "payment"])
def test_actions_require_sign_in(action):
    response = app.test_client().post(f"{BASE}/{action}", json={})
    assert response.status_code == 401


def test_order_error_message_only_exposes_order_prefixed_text():
    class Wrapped(Exception):
        orig = Exception("ORDER: Only a pending order can be confirmed.\nCONTEXT: x")

    assert order_msg(Wrapped()) == "Only a pending order can be confirmed."
    assert order_msg(Exception("could not connect to server 10.0.0.1")) is None


def order_msg(exc):
    return orders.order_error_message(exc)


def test_short_text():
    assert orders._short_text(None, 5) is None
    assert orders._short_text("  ", 5) is None
    assert orders._short_text(" ok ", 5) == "ok"
    assert orders._short_text("toolong", 5) is False
    assert orders._short_text(5, 5) is False


class _Session:
    def __init__(self, error=None):
        self.error = error
        self.rolled_back = False
        self.committed = False
        self.executed = []

    def execute(self, sql, params=None):
        self.executed.append((str(sql), params))
        if self.error:
            raise self.error

    def commit(self):
        self.committed = True

    def rollback(self):
        self.rolled_back = True

    def remove(self):
        pass


def _run(monkeypatch, session, order=None):
    order = order if order is not None else {"branch_id": "branch-1"}
    monkeypatch.setattr(orders.db, "session", session)
    monkeypatch.setattr(orders, "_load_order", lambda business_id, order_id: order)
    monkeypatch.setattr(orders, "_check_branch", lambda branch_id: None)
    with app.test_request_context():
        g.business_id = BUSINESS
        g.current_user_id = "user-1"
        result = orders._run_order_action(
            uuid.UUID(BUSINESS), uuid.UUID(ORDER),
            "SELECT public.confirm_online_order(:business_id, :order_id, :user_id)",
            {}, "done",
        )
    response, status = result
    return response, status


def test_action_success_commits_and_returns_the_order(monkeypatch):
    session = _Session()
    response, status = _run(monkeypatch, session, {"branch_id": "b", "id": "o"})
    assert status == 200
    assert response.get_json()["message"] == "done"
    assert session.committed and not session.rolled_back
    assert session.executed[0][1]["user_id"] == "user-1"


def test_unknown_order_is_404_and_other_business_is_403(monkeypatch):
    monkeypatch.setattr(orders.db, "session", _Session())
    monkeypatch.setattr(orders, "_load_order", lambda b, o: None)
    with app.test_request_context():
        g.business_id = BUSINESS
        g.current_user_id = "user-1"
        _, status = orders._run_order_action(
            uuid.UUID(BUSINESS), uuid.UUID(ORDER), "SELECT 1", {}, "x")
        assert status == 404
        g.business_id = str(uuid.uuid4())
        _, status = orders._run_order_action(
            uuid.UUID(BUSINESS), uuid.UUID(ORDER), "SELECT 1", {}, "x")
        assert status == 403


def test_order_conflicts_are_shown_and_rolled_back(monkeypatch):
    class Conflict(Exception):
        orig = Exception("ORDER: Not enough stock to confirm this order (Seed is short by 2).")

    session = _Session(Conflict())
    response, status = _run(monkeypatch, session)
    assert status == 409
    assert "Not enough stock to confirm" in response.get_json()["message"]
    assert session.rolled_back and not session.committed


def test_internal_errors_are_hidden(monkeypatch):
    session = _Session(Exception("password=secret host=db.internal"))
    response, status = _run(monkeypatch, session)
    assert status == 500
    assert "secret" not in response.get_data(as_text=True)
    assert session.rolled_back


def test_summary_route_is_registered_and_needs_sign_in():
    assert any(
        rule.rule == "/api/businesses/<uuid:business_id>/orders/summary"
        and "GET" in rule.methods
        for rule in app.url_map.iter_rules()
    )
    response = app.test_client().get(f"/api/businesses/{BUSINESS}/orders/summary")
    assert response.status_code == 401


def test_summary_is_not_shadowed_by_the_order_detail_route():
    adapter = app.url_map.bind("localhost")
    endpoint, _ = adapter.match(
        f"/api/businesses/{BUSINESS}/orders/summary", method="GET"
    )
    assert endpoint.endswith("business_order_summary")
