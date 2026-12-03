import os

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg://test:test@127.0.0.1:5432/myduka_test",
)

import alerts


class _Result:
    def __init__(self, row=None, scalar=None):
        self.row, self._scalar = row, scalar

    def first(self):
        return self.row

    def scalar(self):
        return self._scalar


class _Session:
    def __init__(self, prefs, count=0):
        self.prefs, self.count, self.calls = prefs, count, []

    def execute(self, statement, params=None):
        sql = " ".join(str(statement).split())
        self.calls.append((sql, params or {}))
        if "business_settings" in sql:
            value = self.prefs.get(params["key"])
            return _Result(row=None if value is None else (value,))
        return _Result(scalar=self.count)


def test_missing_preferences_count_as_on():
    out = alerts.navbar_alerts(_Session({}, count=4), "b1", True)
    assert out == {"new_orders": {"enabled": True},
                   "low_stock": {"enabled": True, "count": 4}}


def test_switched_off_alerts_are_hidden_and_not_counted():
    session = _Session({"newOrderNotification": "false", "lowStockNotification": "false"}, count=9)
    out = alerts.navbar_alerts(session, "b1", True)
    assert out["new_orders"] == {"enabled": False}
    assert out["low_stock"] == {"enabled": False, "count": None}
    assert not [c for c in session.calls if "branch_product_stock" in c[0]]


def test_members_without_stock_access_get_no_low_stock_count():
    out = alerts.navbar_alerts(_Session({}, count=9), "b1", False)
    assert out["low_stock"] == {"enabled": False, "count": None}


def test_branch_scope_is_passed_to_the_count():
    session = _Session({}, count=1)
    alerts.navbar_alerts(session, "b1", True, branch_ids=["x", "y"])
    params = [p for s, p in session.calls if "branch_product_stock" in s][0]
    assert params["branch_ids"] == ["x", "y"]
    session = _Session({}, count=1)
    alerts.navbar_alerts(session, "b1", True, branch_ids=None)
    assert [p for s, p in session.calls if "branch_product_stock" in s][0]["branch_ids"] is None
