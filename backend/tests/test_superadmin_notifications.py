import os

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg://test:test@127.0.0.1:5432/myduka_test",
)

import superadmin_notifications as sn


class _Result:
    def __init__(self, row):
        self.row = row

    def mappings(self):
        return self

    def first(self):
        return self.row


class _Session:
    def __init__(self, by_fragment):
        self.by_fragment = by_fragment
        self.sql = []

    def execute(self, statement, params=None):
        sql = " ".join(str(statement).split())
        self.sql.append(sql)
        for fragment, row in self.by_fragment.items():
            if fragment in sql:
                return _Result(row)
        return _Result({"n": 0, "names": None})


def test_quiet_platform_has_no_alerts():
    assert sn.build_notifications(_Session({})) == {"notifications": []}


def test_alerts_are_sorted_by_urgency_and_carry_names():
    session = _Session({
        "status = 'past_due'": {"n": 1, "names": ["Duka A"]},
        "interval '7 days'": {"n": 8, "names": ["B", "C", "D", "E", "F"]},
        "created_at >=": {"n": 2, "names": ["New 1", "New 2"]},
    })
    out = sn.build_notifications(session)["notifications"]
    assert [a["id"] for a in out] == ["past_due", "trial_ending", "new_businesses"]
    assert out[0]["severity"] == "danger" and out[0]["names"] == ["Duka A"]
    assert out[1]["title"] == "Trials ending within 7 days"
    assert out[1]["count"] == 8 and out[1]["more"] == 3
    assert out[2]["title"] == "New businesses in the last 7 days"
    assert out[2]["link"] == "/superadmin/businesses"


def test_trials_ended_and_suspended_are_reported():
    session = _Session({
        "status = 'trial' AND s.trial_ends_at < now()": {"n": 1, "names": ["Old Trial"]},
        "is_active IS FALSE": {"n": 1, "names": ["Paused"]},
    })
    ids = [a["id"] for a in sn.build_notifications(session)["notifications"]]
    assert ids == ["trial_ended", "suspended"]


def test_all_queries_format_cleanly():
    for _, _, title, _, sql in sn.CHECKS:
        assert "{" not in sn._fill(sql) and "{" not in sn._fill(title)
