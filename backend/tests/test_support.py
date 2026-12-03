import os

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg://test:test@127.0.0.1:5432/myduka_test",
)

import support


class _Result:
    def __init__(self, rows=None, scalar=None):
        self.rows, self._scalar = rows or [], scalar

    def mappings(self):
        return self

    def all(self):
        return self.rows

    def first(self):
        return self.rows[0] if self.rows else None

    def scalar(self):
        return self._scalar


class _Session:
    def __init__(self, *handlers):
        self.handlers, self.calls = list(handlers), []

    def execute(self, statement, params=None):
        sql = " ".join(str(statement).split())
        self.calls.append((sql, params or {}))
        for fragment, result in self.handlers:
            if fragment in sql:
                return result
        raise AssertionError(f"unexpected SQL: {sql}")

    def ran(self, fragment):
        return [p for s, p in self.calls if fragment in s]


def test_new_ticket_is_cleaned_and_validated():
    fields, err = support.parse_new_ticket(
        {"subject": "  Receipts   not printing ", "category": "Technical", "message": "  Help!  \n\nPlease  "})
    assert err is None
    assert fields == {"subject": "Receipts not printing", "category": "technical", "body": "Help!\n\nPlease"}
    for body, text in [
        ({"subject": "ab", "message": "x"}, "subject"),
        ({"subject": "Valid subject", "category": "sales", "message": "x"}, "category"),
        ({"subject": "Valid subject", "message": "  "}, "Describe"),
        ({"subject": "Valid subject", "message": "x" * 4001}, "4000"),
        ([], "JSON"),
    ]:
        fields, err = support.parse_new_ticket(body)
        assert fields is None and text in err, (body, err)


def test_message_and_status_validation():
    assert support.parse_message({"body": " hello "}) == ("hello", None)
    assert support.parse_message({"body": " "})[0] is None
    assert support.parse_message({"body": "x" * 4001})[1] == "The message cannot exceed 4000 characters."
    assert support.parse_status({"status": "resolved"}) == ("resolved", None)
    assert support.parse_status({"status": "done"})[0] is None
    assert support.parse_status(None)[0] is None


def test_platform_reply_sets_pending_and_business_reply_reopens():
    for author, expected in (("platform", "pending"), ("business", "open")):
        session = _Session(
            ("INSERT INTO public.support_messages", _Result()),
            ("UPDATE public.support_tickets", _Result()),
        )
        assert support.add_message(session, {"id": "t1", "status": "resolved"}, "u1", author, "hi") is None
        assert session.ran("UPDATE public.support_tickets")[0]["status"] == expected
        assert session.ran("INSERT INTO public.support_messages")[0]["author_type"] == author


def test_closed_ticket_refuses_messages():
    session = _Session()
    err = support.add_message(session, {"id": "t1", "status": "closed"}, "u1", "business", "hi")
    assert "closed" in err and session.calls == []


def test_open_ticket_writes_ticket_then_first_message():
    session = _Session(
        ("INSERT INTO public.support_tickets", _Result(scalar="t9")),
        ("INSERT INTO public.support_messages", _Result()),
    )
    ticket_id = support.open_ticket(
        session, "b1", "u1", {"subject": "S", "category": "billing", "body": "B"})
    assert ticket_id == "t9"
    assert session.ran("INSERT INTO public.support_messages")[0]["ticket_id"] == "t9"
    assert session.ran("INSERT INTO public.support_tickets")[0]["business_id"] == "b1"


def test_business_view_includes_support_contact():
    session = _Session(
        ("FROM public.support_tickets t", _Result([{"id": "t1", "subject": "S"}])),
        ("FROM public.platform_settings", _Result([
            {"key": "support_email", "value": "help@myduka.co"},
            {"key": "support_phone", "value": None}])),
    )
    out = support.business_tickets(session, "b1")
    assert out["contact"] == {"email": "help@myduka.co", "phone": ""}
    assert out["tickets"] == [{"id": "t1", "subject": "S"}]


def test_admin_list_escapes_search_and_reports_counts():
    session = _Session(
        ("count(*) OVER () AS total", _Result([{"id": "t1", "total": 3}])),
        ("GROUP BY status", _Result([{"status": "open", "n": 2}, {"status": "closed", "n": 1}])),
    )
    out = support.admin_tickets(session, status="bogus", search=" 50%_off ", page="2", per_page="500")
    params = session.ran("count(*) OVER () AS total")[0]
    assert params["status"] == "" and params["pattern"] == "%50\\%\\_off%"
    assert params["limit"] == 50 and params["offset"] == 50
    assert out["total"] == 3 and out["tickets"] == [{"id": "t1"}]
    assert out["counts"] == {"open": 2, "pending": 0, "resolved": 0, "closed": 1}


def test_ticket_lookup_scopes_to_business():
    session = _Session(("FROM public.support_tickets t", _Result([])))
    assert support.get_ticket(session, "t1", "b1") is None
    assert session.calls[0][1] == {"ticket_id": "t1", "business_id": "b1"}
