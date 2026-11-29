import os

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg://test:test@127.0.0.1:5432/myduka_test",
)
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_ANON_KEY", "test-anon-key")

import pytest

from app import app
import customer_auth
import routes.storefront_account_routes as accounts
import routes.storefront_routes as storefront
from routes.storefront_account_routes import (
    normalize_email,
    validate_address,
    validate_password,
    validate_profile,
    validate_registration,
)

SECRET = "x" * 40
SHOP_ID = "11111111-1111-1111-1111-111111111111"
OTHER_SHOP_ID = "22222222-2222-2222-2222-222222222222"
CUSTOMER_ID = "33333333-3333-3333-3333-333333333333"
CUSTOMER = {"name": "Jane", "phone": "254712345678"}


@pytest.fixture(autouse=True)
def configured(monkeypatch):
    monkeypatch.setenv("CUSTOMER_AUTH_SECRET", SECRET)


# ---------------------------------------------------------------------------
# Validation
# ---------------------------------------------------------------------------

def test_normalize_email():
    assert normalize_email(" Jane@Example.COM ") == "jane@example.com"
    assert normalize_email(None) is None
    assert normalize_email("   ") is None
    for bad in ("jane", "jane@", "@x.com", "a b@x.com", "j@x", 5, "a@b.co" + "m" * 200):
        assert normalize_email(bad) is False


@pytest.mark.parametrize("value", [None, 12345678, "short", "x" * 129])
def test_bad_passwords(value):
    assert validate_password(value)


def test_good_password():
    assert validate_password("12345678") is None
    assert validate_password("x" * 128) is None


def test_registration_is_normalised():
    clean, problem = validate_registration({
        "name": " Jane ", "phone": "0712 345 678", "email": "Jane@X.com",
        "password": "correct horse",
    })
    assert problem is None
    assert clean == {
        "name": "Jane", "phone": "254712345678",
        "email": "jane@x.com", "password": "correct horse",
    }


@pytest.mark.parametrize(
    "payload, fragment",
    [
        (None, "account details"),
        ({"name": "", "phone": "0712345678", "password": "12345678"}, "name"),
        ({"name": "J", "phone": "abc", "password": "12345678"}, "phone"),
        ({"name": "J", "phone": "0712345678", "email": "nope", "password": "12345678"}, "email"),
        ({"name": "J", "phone": "0712345678", "password": "short"}, "password"),
    ],
)
def test_registration_rejects_bad_input(payload, fragment):
    clean, problem = validate_registration(payload)
    assert clean is None
    assert fragment in problem.lower()


def test_profile_cannot_change_phone():
    clean, problem = validate_profile({"name": "Jo", "email": "", "phone": "0700000000"})
    assert problem is None
    assert clean == {"name": "Jo", "email": None}


def test_address_defaults_to_the_account_name_and_phone():
    clean, problem = validate_address({"address_line": " Ngong Rd "}, CUSTOMER)
    assert problem is None
    assert clean["recipient_name"] == "Jane"
    assert clean["phone"] == "254712345678"
    assert clean["address_line"] == "Ngong Rd"
    assert clean["is_default"] is False


@pytest.mark.parametrize(
    "payload",
    [
        None,
        {},
        {"address_line": "   "},
        {"address_line": "x" * 301},
        {"address_line": "a", "phone": "abc"},
        {"address_line": "a", "city": "c" * 101},
        {"address_line": "a", "recipient_name": "n" * 101},
        {"address_line": "a", "is_default": "yes"},
    ],
)
def test_bad_addresses(payload):
    clean, problem = validate_address(payload, CUSTOMER)
    assert clean is None and problem


# ---------------------------------------------------------------------------
# Tokens
# ---------------------------------------------------------------------------

def test_token_round_trip():
    token = customer_auth.issue_token(CUSTOMER_ID, SHOP_ID, "hash")
    payload = customer_auth.read_token(token)
    assert payload["c"] == CUSTOMER_ID
    assert payload["b"] == SHOP_ID
    assert payload["p"] == customer_auth.password_fingerprint("hash")


def test_tampered_or_foreign_tokens_are_rejected(monkeypatch):
    token = customer_auth.issue_token(CUSTOMER_ID, SHOP_ID, "hash")
    assert customer_auth.read_token(token[:-2] + "xx") is None
    assert customer_auth.read_token("garbage") is None
    assert customer_auth.read_token("") is None
    assert customer_auth.read_token(None) is None

    monkeypatch.setenv("CUSTOMER_AUTH_SECRET", "y" * 40)
    assert customer_auth.read_token(token) is None


def test_expired_tokens_are_rejected(monkeypatch):
    token = customer_auth.issue_token(CUSTOMER_ID, SHOP_ID, "hash")
    monkeypatch.setattr(customer_auth, "TOKEN_MAX_AGE", -1)
    assert customer_auth.read_token(token) is None


def test_short_secret_switches_accounts_off(monkeypatch):
    monkeypatch.setenv("CUSTOMER_AUTH_SECRET", "short")
    assert not customer_auth.accounts_configured()
    monkeypatch.delenv("CUSTOMER_AUTH_SECRET")
    assert not customer_auth.accounts_configured()
    assert customer_auth.read_token("anything") is None


def test_password_hashing():
    hashed = customer_auth.hash_password("correct horse")
    assert hashed != "correct horse"
    assert customer_auth.verify_password(hashed, "correct horse")
    assert not customer_auth.verify_password(hashed, "wrong horse")
    assert not customer_auth.verify_password(None, "anything")


class _Request:
    def __init__(self, value):
        self.headers = {"Authorization": value} if value is not None else {}


def test_bearer_token_parsing():
    assert customer_auth.bearer_token(_Request("Bearer abc")) == "abc"
    assert customer_auth.bearer_token(_Request("bearer  abc ")) == "abc"
    assert customer_auth.bearer_token(_Request("Basic abc")) is None
    assert customer_auth.bearer_token(_Request("Bearer ")) is None
    assert customer_auth.bearer_token(_Request(None)) is None


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

def test_account_routes_are_registered():
    routes = {
        (rule.rule, method)
        for rule in app.url_map.iter_rules()
        for method in rule.methods
    }
    base = "/api/storefront/<slug>/account"
    for expected in [
        (f"{base}/register", "POST"),
        (f"{base}/login", "POST"),
        (f"{base}/me", "GET"),
        (f"{base}/me", "PUT"),
        (f"{base}/password", "POST"),
        (f"{base}/addresses", "GET"),
        (f"{base}/addresses", "POST"),
        (f"{base}/addresses/<address_id>", "PUT"),
        (f"{base}/addresses/<address_id>", "DELETE"),
        (f"{base}/orders", "GET"),
        (f"{base}/orders/<order_id>", "GET"),
    ]:
        assert expected in routes


ENDPOINTS = [
    ("post", "register"), ("post", "login"), ("get", "me"), ("put", "me"),
    ("post", "password"), ("get", "addresses"), ("post", "addresses"),
    ("get", "orders"),
]


def test_endpoints_answer_503_when_accounts_are_not_configured(monkeypatch):
    monkeypatch.delenv("CUSTOMER_AUTH_SECRET")
    client = app.test_client()
    for method, path in ENDPOINTS:
        response = getattr(client, method)(f"/api/storefront/agro/account/{path}", json={})
        assert response.status_code == 503, path


def test_unknown_or_invalid_shop_is_404(monkeypatch):
    client = app.test_client()
    monkeypatch.setattr(accounts, "_load_published_shop", lambda slug: (None, None))
    for method, path in ENDPOINTS:
        response = getattr(client, method)(f"/api/storefront/agro/account/{path}", json={})
        assert response.status_code == 404, path
    response = client.post("/api/storefront/-bad-/account/login", json={})
    assert response.status_code == 404


class _Result:
    def __init__(self, rows=None, scalar=None):
        self.rows = rows or []
        self._scalar = scalar

    def mappings(self):
        return self

    def first(self):
        return self.rows[0] if self.rows else None

    def all(self):
        return self.rows

    def scalar(self):
        return self._scalar


class _Session:
    """Scripted session: each handler is (sql fragment, result or callable)."""

    def __init__(self, *handlers):
        self.handlers = list(handlers)
        self.calls = []
        self.commits = 0
        self.rollbacks = 0

    def execute(self, statement, params=None):
        sql = " ".join(str(statement).split())
        self.calls.append((sql, params or {}))
        for fragment, result in self.handlers:
            if fragment in sql:
                return result(params) if callable(result) else result
        raise AssertionError(f"unexpected SQL: {sql}")

    def commit(self):
        self.commits += 1

    def rollback(self):
        self.rollbacks += 1

    def remove(self):
        pass

    def ran(self, fragment):
        return [params for sql, params in self.calls if fragment in sql]


def _open_shop(monkeypatch, business_id=SHOP_ID):
    shop = {"business_id": business_id, "allow_guest_checkout": True,
            "delivery_enabled": True, "pickup_enabled": True}
    for module in (accounts, storefront):
        monkeypatch.setattr(module, "_load_published_shop", lambda slug: (shop, "branch"))
    return shop


def _use(monkeypatch, session):
    monkeypatch.setattr(accounts.db, "session", session)
    monkeypatch.setattr(customer_auth.db, "session", session)
    monkeypatch.setattr(storefront.db, "session", session)


def _credential_row(password="correct horse", **overrides):
    row = {
        "customer_id": CUSTOMER_ID,
        "password_hash": customer_auth.hash_password(password),
        "is_locked": False,
        "full_name": "Jane",
        "email": "jane@x.com",
        "phone": "254712345678",
        "is_active": True,
    }
    row.update(overrides)
    return row


def _login(client, identifier="0712345678", password="correct horse"):
    return client.post(
        "/api/storefront/agro/account/login",
        json={"identifier": identifier, "password": password},
    )


def test_register_creates_an_account_and_returns_a_token(monkeypatch):
    _open_shop(monkeypatch)
    session = _Session(
        ("pg_advisory_xact_lock", _Result()),
        ("FROM public.customer_credentials", _Result()),
        ("INSERT INTO public.customers", _Result(scalar=CUSTOMER_ID)),
        ("INSERT INTO public.customer_credentials", _Result()),
    )
    _use(monkeypatch, session)
    response = app.test_client().post(
        "/api/storefront/agro/account/register",
        json={"name": "Jane", "phone": "0712 345 678", "email": "J@X.com",
              "password": "correct horse"},
    )
    assert response.status_code == 201
    body = response.get_json()
    assert body["customer"]["phone"] == "254712345678"
    assert body["customer"]["email"] == "j@x.com"
    assert "password" not in str(body)
    assert response.headers["Cache-Control"] == "no-store"
    assert customer_auth.read_token(body["token"])["b"] == SHOP_ID

    stored = session.ran("INSERT INTO public.customer_credentials")[0]
    assert stored["password_hash"] != "correct horse"
    assert stored["business_id"] == SHOP_ID
    assert session.commits == 1


def test_register_refuses_a_second_account_for_the_same_phone_or_email(monkeypatch):
    _open_shop(monkeypatch)
    session = _Session(
        ("pg_advisory_xact_lock", _Result()),
        ("FROM public.customer_credentials", _Result(rows=[(1,)])),
    )
    _use(monkeypatch, session)
    response = app.test_client().post(
        "/api/storefront/agro/account/register",
        json={"name": "Jane", "phone": "0712345678", "password": "correct horse"},
    )
    assert response.status_code == 409
    assert session.commits == 0


def test_register_rejects_bad_input_before_touching_the_database(monkeypatch):
    _open_shop(monkeypatch)
    _use(monkeypatch, _Session())
    response = app.test_client().post(
        "/api/storefront/agro/account/register",
        json={"name": "Jane", "phone": "0712345678", "password": "short"},
    )
    assert response.status_code == 400


def test_register_hides_internal_errors(monkeypatch):
    _open_shop(monkeypatch)

    class Broken(_Session):
        def execute(self, statement, params=None):
            raise RuntimeError("password=secret host=db")

    session = Broken()
    _use(monkeypatch, session)
    response = app.test_client().post(
        "/api/storefront/agro/account/register",
        json={"name": "Jane", "phone": "0712345678", "password": "correct horse"},
    )
    assert response.status_code == 500
    assert "secret" not in response.get_data(as_text=True)
    assert session.rollbacks == 1


def test_login_success_returns_a_token_and_resets_the_counter(monkeypatch):
    _open_shop(monkeypatch)
    session = _Session(
        ("FROM public.customer_credentials cr", _Result(rows=[_credential_row()])),
        ("SET failed_login_count = 0", _Result()),
    )
    _use(monkeypatch, session)
    response = _login(app.test_client())
    assert response.status_code == 200
    body = response.get_json()
    assert body["customer"]["name"] == "Jane"
    assert customer_auth.read_token(body["token"])["c"] == CUSTOMER_ID
    assert session.ran("login_phone")[0]["value"] == "254712345678"
    assert session.commits == 1


def test_login_by_email_looks_up_the_lower_cased_email(monkeypatch):
    _open_shop(monkeypatch)
    session = _Session(
        ("FROM public.customer_credentials cr", _Result(rows=[_credential_row()])),
        ("SET failed_login_count = 0", _Result()),
    )
    _use(monkeypatch, session)
    assert _login(app.test_client(), identifier=" Jane@X.com ").status_code == 200
    assert session.ran("login_email")[0]["value"] == "jane@x.com"


def test_wrong_password_and_unknown_user_look_the_same(monkeypatch):
    _open_shop(monkeypatch)
    wrong = _Session(
        ("FROM public.customer_credentials cr", _Result(rows=[_credential_row()])),
        ("failed_login_count + 1", _Result()),
    )
    _use(monkeypatch, wrong)
    first = _login(app.test_client(), password="not the password")
    assert first.status_code == 401
    assert wrong.ran("failed_login_count + 1")
    assert wrong.commits == 1

    unknown = _Session(("FROM public.customer_credentials cr", _Result()))
    _use(monkeypatch, unknown)
    second = _login(app.test_client())
    assert second.status_code == 401
    assert second.get_json() == first.get_json()
    assert unknown.commits == 0

    _use(monkeypatch, _Session())
    assert _login(app.test_client(), identifier="not a phone").status_code == 401


def test_locked_accounts_are_refused_without_checking_the_password(monkeypatch):
    _open_shop(monkeypatch)
    session = _Session(
        ("FROM public.customer_credentials cr",
         _Result(rows=[_credential_row(is_locked=True)])),
    )
    _use(monkeypatch, session)
    response = _login(app.test_client())
    assert response.status_code == 429
    assert session.commits == 0


def test_inactive_accounts_cannot_sign_in(monkeypatch):
    _open_shop(monkeypatch)
    session = _Session(
        ("FROM public.customer_credentials cr",
         _Result(rows=[_credential_row(is_active=False)])),
    )
    _use(monkeypatch, session)
    assert _login(app.test_client()).status_code == 403


def test_login_requires_both_fields(monkeypatch):
    _open_shop(monkeypatch)
    _use(monkeypatch, _Session())
    client = app.test_client()
    for payload in (None, {}, {"identifier": "x"}, {"password": "x"},
                    {"identifier": 1, "password": "x"}):
        response = client.post("/api/storefront/agro/account/login", json=payload)
        assert response.status_code == 400


def _token_session(password="correct horse", **extra):
    row = {
        "id": CUSTOMER_ID, "business_id": SHOP_ID, "full_name": "Jane",
        "email": "jane@x.com", "phone": "254712345678", "is_active": True,
        "password_hash": customer_auth.hash_password(password),
    }
    row.update(extra)
    token = customer_auth.issue_token(CUSTOMER_ID, SHOP_ID, row["password_hash"])
    return row, token


def _auth(token):
    return {"Authorization": f"Bearer {token}"}


def test_signed_in_endpoints_reject_missing_or_bad_tokens(monkeypatch):
    _open_shop(monkeypatch)
    _use(monkeypatch, _Session())
    client = app.test_client()
    for path in ("me", "addresses", "orders"):
        url = f"/api/storefront/agro/account/{path}"
        assert client.get(url).status_code == 401
        assert client.get(url, headers=_auth("garbage")).status_code == 401


def test_token_from_another_shop_is_rejected(monkeypatch):
    row, token = _token_session()
    _open_shop(monkeypatch, business_id=OTHER_SHOP_ID)
    session = _Session(("FROM public.customers c", _Result(rows=[row])))
    _use(monkeypatch, session)
    response = app.test_client().get(
        "/api/storefront/agro/account/me", headers=_auth(token)
    )
    assert response.status_code == 401
    assert not session.calls  # refused before any lookup


def test_deactivated_customer_and_changed_password_invalidate_the_token(monkeypatch):
    row, token = _token_session()
    _open_shop(monkeypatch)
    client = app.test_client()

    _use(monkeypatch, _Session(
        ("FROM public.customers c", _Result(rows=[{**row, "is_active": False}]))
    ))
    assert client.get("/api/storefront/agro/account/me", headers=_auth(token)).status_code == 401

    _use(monkeypatch, _Session(
        ("FROM public.customers c",
         _Result(rows=[{**row, "password_hash": customer_auth.hash_password("new one")}]))
    ))
    assert client.get("/api/storefront/agro/account/me", headers=_auth(token)).status_code == 401

    _use(monkeypatch, _Session(("FROM public.customers c", _Result())))
    assert client.get("/api/storefront/agro/account/me", headers=_auth(token)).status_code == 401


def test_me_returns_the_profile_without_the_password_hash(monkeypatch):
    row, token = _token_session()
    _open_shop(monkeypatch)
    _use(monkeypatch, _Session(("FROM public.customers c", _Result(rows=[row]))))
    response = app.test_client().get(
        "/api/storefront/agro/account/me", headers=_auth(token)
    )
    assert response.status_code == 200
    body = response.get_json()
    assert body["customer"] == {
        "id": CUSTOMER_ID, "name": "Jane", "email": "jane@x.com",
        "phone": "254712345678",
    }
    assert "hash" not in response.get_data(as_text=True)


def test_change_password_needs_the_current_password_and_issues_a_new_token(monkeypatch):
    row, token = _token_session()
    _open_shop(monkeypatch)
    session = _Session(
        ("FROM public.customers c", _Result(rows=[row])),
        ("UPDATE public.customer_credentials", _Result()),
    )
    _use(monkeypatch, session)
    client = app.test_client()
    url = "/api/storefront/agro/account/password"

    wrong = client.post(url, headers=_auth(token),
                        json={"current_password": "nope", "new_password": "brand new pass"})
    assert wrong.status_code == 403
    assert not session.ran("UPDATE public.customer_credentials")

    weak = client.post(url, headers=_auth(token),
                       json={"current_password": "correct horse", "new_password": "short"})
    assert weak.status_code == 400

    ok = client.post(url, headers=_auth(token),
                     json={"current_password": "correct horse",
                           "new_password": "brand new pass"})
    assert ok.status_code == 200
    new_hash = session.ran("UPDATE public.customer_credentials")[0]["password_hash"]
    assert customer_auth.verify_password(new_hash, "brand new pass")
    new_token = ok.get_json()["token"]
    assert customer_auth.read_token(new_token)["p"] == customer_auth.password_fingerprint(new_hash)
    assert new_token != token


def test_profile_update_changes_both_tables(monkeypatch):
    row, token = _token_session()
    _open_shop(monkeypatch)
    session = _Session(
        ("FROM public.customers c", _Result(rows=[row])),
        ("UPDATE public.customers", _Result()),
        ("UPDATE public.customer_credentials", _Result()),
    )
    _use(monkeypatch, session)
    response = app.test_client().put(
        "/api/storefront/agro/account/me", headers=_auth(token),
        json={"name": "Jane K", "email": "New@X.com"},
    )
    assert response.status_code == 200
    assert response.get_json()["customer"]["email"] == "new@x.com"
    assert session.ran("UPDATE public.customer_credentials")[0]["email"] == "new@x.com"
    assert session.commits == 1


def test_address_limit_and_first_address_becomes_default(monkeypatch):
    row, token = _token_session()
    _open_shop(monkeypatch)
    client = app.test_client()
    url = "/api/storefront/agro/account/addresses"

    full = _Session(
        ("FROM public.customers c", _Result(rows=[row])),
        ("FOR UPDATE", _Result()),
        ("SELECT count(*)", _Result(scalar=accounts.MAX_ADDRESSES)),
    )
    _use(monkeypatch, full)
    response = client.post(url, headers=_auth(token), json={"address_line": "Ngong Rd"})
    assert response.status_code == 409
    assert not full.ran("INSERT INTO public.customer_addresses")

    first = _Session(
        ("FROM public.customers c", _Result(rows=[row])),
        ("FOR UPDATE", _Result()),
        ("SELECT count(*)", _Result(scalar=0)),
        ("SET is_default = false", _Result()),
        ("INSERT INTO public.customer_addresses", _Result(scalar="addr-1")),
        ("FROM public.customer_addresses", _Result(rows=[])),
    )
    _use(monkeypatch, first)
    response = client.post(url, headers=_auth(token), json={"address_line": "Ngong Rd"})
    assert response.status_code == 201
    inserted = first.ran("INSERT INTO public.customer_addresses")[0]
    assert inserted["is_default"] is True
    assert inserted["business_id"] == SHOP_ID
    assert inserted["customer_id"] == CUSTOMER_ID


def test_other_customers_addresses_and_orders_are_not_found(monkeypatch):
    row, token = _token_session()
    _open_shop(monkeypatch)
    session = _Session(
        ("FROM public.customers c", _Result(rows=[row])),
        ("FOR UPDATE", _Result()),
        ("DELETE FROM public.customer_addresses", _Result()),
        ("FROM public.online_orders", _Result()),
    )
    _use(monkeypatch, session)
    client = app.test_client()
    other = "44444444-4444-4444-4444-444444444444"

    assert client.put(
        f"/api/storefront/agro/account/addresses/{other}",
        headers=_auth(token), json={"address_line": "x"},
    ).status_code == 404
    assert client.delete(
        f"/api/storefront/agro/account/addresses/{other}", headers=_auth(token)
    ).status_code == 404
    assert client.get(
        f"/api/storefront/agro/account/orders/{other}", headers=_auth(token)
    ).status_code == 404
    assert client.get(
        "/api/storefront/agro/account/orders/not-a-uuid", headers=_auth(token)
    ).status_code == 404
    # Every ownership check is scoped to this customer and this shop.
    for params in session.ran("customer_id"):
        if "customer_id" in params:
            assert params["customer_id"] == CUSTOMER_ID
        assert params["business_id"] == SHOP_ID


def test_order_history_is_scoped_to_the_customer(monkeypatch):
    row, token = _token_session()
    _open_shop(monkeypatch)
    session = _Session(
        ("FROM public.customers c", _Result(rows=[row])),
        ("FROM public.online_orders", _Result(rows=[{
            "id": "o1", "order_number": "ON-000001", "order_status": "pending",
            "payment_status": "pending", "fulfillment_type": "pickup",
            "total_amount": 250, "placed_at": None,
        }])),
    )
    _use(monkeypatch, session)
    response = app.test_client().get(
        "/api/storefront/agro/account/orders", headers=_auth(token)
    )
    assert response.status_code == 200
    assert response.get_json()["orders"][0]["order_number"] == "ON-000001"
    query = session.ran("FROM public.online_orders")[0]
    assert query["customer_id"] == CUSTOMER_ID
    assert query["business_id"] == SHOP_ID


# ---------------------------------------------------------------------------
# Checkout integration
# ---------------------------------------------------------------------------

ORDER = {
    "customer": {"name": "Jane", "phone": "0712345678"},
    "order_type": "pickup",
    "payment_method": "cash",
    "items": [{"product_id": "55555555-5555-5555-5555-555555555555", "quantity": 1}],
}


def test_guest_only_shops_now_ask_for_sign_in(monkeypatch):
    _open_shop(monkeypatch)
    shop = dict(storefront._load_published_shop("x")[0], allow_guest_checkout=False)
    monkeypatch.setattr(storefront, "_load_published_shop", lambda slug: (shop, "branch"))
    _use(monkeypatch, _Session())
    response = app.test_client().post("/api/storefront/agro/orders", json=ORDER)
    assert response.status_code == 401


def test_a_stale_token_is_refused_instead_of_becoming_a_guest_order(monkeypatch):
    _open_shop(monkeypatch)
    session = _Session()
    _use(monkeypatch, session)
    response = app.test_client().post(
        "/api/storefront/agro/orders", json=ORDER, headers=_auth("garbage")
    )
    assert response.status_code == 401
    assert not session.ran("place_online_order")


def test_signed_in_order_is_linked_to_the_account(monkeypatch):
    row, token = _token_session()
    _open_shop(monkeypatch)
    order_id = "66666666-6666-6666-6666-666666666666"
    header = {
        "id": order_id, "order_number": "ON-000001", "order_status": "pending",
        "payment_status": "pending", "fulfillment_type": "pickup", "subtotal": 10,
        "total_amount": 10, "customer_name": "Jane", "customer_phone": "254712345678",
        "customer_email": None, "delivery_address": None, "placed_at": None,
    }
    session = _Session(
        ("FROM public.customers c", _Result(rows=[row])),
        ("place_online_order", _Result(scalar=order_id)),
        ("SET customer_id", _Result()),
        ("FROM public.online_orders", _Result(rows=[header])),
        ("FROM public.online_order_items", _Result(rows=[])),
    )
    _use(monkeypatch, session)
    monkeypatch.setattr(storefront, "notify_new_order", lambda shop, summary: None)
    response = app.test_client().post(
        "/api/storefront/agro/orders", json=ORDER, headers=_auth(token)
    )
    assert response.status_code == 201
    link = session.ran("SET customer_id")[0]
    assert link["customer_id"] == CUSTOMER_ID
    assert link["order_id"] == order_id
    assert link["business_id"] == SHOP_ID
    assert session.commits == 1


def test_guest_order_is_not_linked_to_any_account(monkeypatch):
    _open_shop(monkeypatch)
    order_id = "66666666-6666-6666-6666-666666666666"
    header = {
        "id": order_id, "order_number": "ON-000002", "order_status": "pending",
        "payment_status": "pending", "fulfillment_type": "pickup", "subtotal": 10,
        "total_amount": 10, "customer_name": "Jane", "customer_phone": "254712345678",
        "customer_email": None, "delivery_address": None, "placed_at": None,
    }
    session = _Session(
        ("place_online_order", _Result(scalar=order_id)),
        ("FROM public.online_orders", _Result(rows=[header])),
        ("FROM public.online_order_items", _Result(rows=[])),
    )
    _use(monkeypatch, session)
    monkeypatch.setattr(storefront, "notify_new_order", lambda shop, summary: None)
    response = app.test_client().post("/api/storefront/agro/orders", json=ORDER)
    assert response.status_code == 201
    assert not session.ran("SET customer_id")


# ---------------------------------------------------------------------------
# Forgotten password
# ---------------------------------------------------------------------------

def _forgot(client, email="Jane@X.com"):
    return client.post("/api/storefront/agro/account/password/forgot",
                       json={"email": email})


def test_reset_tokens_are_separate_from_session_tokens():
    reset = customer_auth.issue_reset_token(CUSTOMER_ID, SHOP_ID, "hash")
    session = customer_auth.issue_token(CUSTOMER_ID, SHOP_ID, "hash")
    assert customer_auth.read_reset_token(reset)["c"] == CUSTOMER_ID
    assert customer_auth.read_token(reset) is None
    assert customer_auth.read_reset_token(session) is None


def test_reset_tokens_expire_after_an_hour(monkeypatch):
    token = customer_auth.issue_reset_token(CUSTOMER_ID, SHOP_ID, "hash")
    monkeypatch.setattr(customer_auth, "RESET_MAX_AGE", -1)
    assert customer_auth.read_reset_token(token) is None


def test_forgot_password_emails_a_link_for_a_known_email(monkeypatch):
    _open_shop(monkeypatch)
    row = {**_credential_row(), "customer_id": CUSTOMER_ID}
    session = _Session(
        ("FROM public.customer_credentials cr", _Result(rows=[row])),
        ("SET reset_requested_at", _Result(rows=[{"customer_id": CUSTOMER_ID}])),
    )
    _use(monkeypatch, session)
    sent = []
    monkeypatch.setattr(accounts.mailer, "send_email",
                        lambda to, subject, body: sent.append((to, subject, body)) or (True, ""))
    monkeypatch.setenv("FRONTEND_URL", "https://shop.example.com/")
    response = _forgot(app.test_client())
    assert response.status_code == 200
    assert session.ran("login_email")[0]["email"] == "jane@x.com"
    assert len(sent) == 1 and sent[0][0] == "jane@x.com"
    assert "https://shop.example.com/s/agro/account#reset=" in sent[0][2]
    token = sent[0][2].split("#reset=")[1].split()[0]
    assert customer_auth.read_reset_token(token)["c"] == CUSTOMER_ID


def test_forgot_password_answers_the_same_for_unknown_or_inactive_accounts(monkeypatch):
    _open_shop(monkeypatch)
    monkeypatch.setattr(accounts.mailer, "send_email",
                        lambda *a: (_ for _ in ()).throw(AssertionError("must not send")))
    client = app.test_client()
    _use(monkeypatch, _Session(("FROM public.customer_credentials cr", _Result())))
    unknown = _forgot(client)
    _use(monkeypatch, _Session(
        ("FROM public.customer_credentials cr",
         _Result(rows=[_credential_row(is_active=False)]))))
    inactive = _forgot(client)
    assert unknown.status_code == inactive.status_code == 200
    assert unknown.get_json() == inactive.get_json()


def test_forgot_password_survives_a_mail_failure_and_validates_input(monkeypatch):
    _open_shop(monkeypatch)
    _use(monkeypatch, _Session(
        ("FROM public.customer_credentials cr", _Result(rows=[_credential_row()])),
        ("SET reset_requested_at", _Result(rows=[{"customer_id": CUSTOMER_ID}])),
    ))
    monkeypatch.setattr(accounts.mailer, "send_email",
                        lambda *a: (False, "Email delivery is not configured on the server."))
    assert _forgot(app.test_client()).status_code == 200
    assert _forgot(app.test_client(), email="not an email").status_code == 400


def _reset(client, token, password="brand new pass"):
    return client.post("/api/storefront/agro/account/password/reset",
                       json={"token": token, "new_password": password})


def test_reset_password_sets_the_new_password_once(monkeypatch):
    _open_shop(monkeypatch)
    row = _credential_row()
    token = customer_auth.issue_reset_token(CUSTOMER_ID, SHOP_ID, row["password_hash"])
    session = _Session(
        ("FROM public.customer_credentials cr", _Result(rows=[row])),
        ("UPDATE public.customer_credentials", _Result()),
    )
    _use(monkeypatch, session)
    response = _reset(app.test_client(), token)
    assert response.status_code == 200
    new_hash = session.ran("UPDATE public.customer_credentials")[0]["password_hash"]
    assert customer_auth.verify_password(new_hash, "brand new pass")
    assert customer_auth.read_token(response.get_json()["token"])["p"] == \
        customer_auth.password_fingerprint(new_hash)

    # Same link again after the password changed: refused.
    used = _Session(
        ("FROM public.customer_credentials cr",
         _Result(rows=[{**row, "password_hash": new_hash}])),
    )
    _use(monkeypatch, used)
    assert _reset(app.test_client(), token).status_code == 400
    assert not used.ran("UPDATE public.customer_credentials")


def test_reset_password_rejects_bad_tokens_weak_passwords_and_other_shops(monkeypatch):
    _open_shop(monkeypatch)
    row = _credential_row()
    session = _Session()
    _use(monkeypatch, session)
    client = app.test_client()
    good = customer_auth.issue_reset_token(CUSTOMER_ID, SHOP_ID, row["password_hash"])
    other = customer_auth.issue_reset_token(CUSTOMER_ID, OTHER_SHOP_ID, row["password_hash"])
    session_token = customer_auth.issue_token(CUSTOMER_ID, SHOP_ID, row["password_hash"])
    assert _reset(client, "garbage").status_code == 400
    assert _reset(client, other).status_code == 400
    assert _reset(client, session_token).status_code == 400
    assert _reset(client, good, password="short").status_code == 400
    assert not session.calls  # nothing touched the database


def test_reset_password_refuses_inactive_accounts(monkeypatch):
    _open_shop(monkeypatch)
    row = _credential_row(is_active=False)
    token = customer_auth.issue_reset_token(CUSTOMER_ID, SHOP_ID, row["password_hash"])
    session = _Session(("FROM public.customer_credentials cr", _Result(rows=[row])))
    _use(monkeypatch, session)
    assert _reset(app.test_client(), token).status_code == 400
    assert not session.ran("UPDATE public.customer_credentials")


def test_forgot_password_is_throttled_per_account(monkeypatch):
    _open_shop(monkeypatch)
    # The atomic claim finds no row: a reset email went out a moment ago.
    session = _Session(
        ("FROM public.customer_credentials cr", _Result(rows=[_credential_row()])),
        ("SET reset_requested_at", _Result()),
    )
    _use(monkeypatch, session)
    monkeypatch.setattr(accounts.mailer, "send_email",
                        lambda *a: (_ for _ in ()).throw(AssertionError("must not send")))
    first = _forgot(app.test_client())
    assert first.status_code == 200
    assert first.get_json()["message"] == accounts.RESET_SENT  # same answer
    claim = session.ran("SET reset_requested_at")[0]
    assert claim["minutes"] == customer_auth.RESET_EMAIL_INTERVAL_MINUTES


# ---------------------------------------------------------------------------
# Owner switch: customer accounts off
# ---------------------------------------------------------------------------

def _accounts_off(monkeypatch):
    shop = {"business_id": SHOP_ID, "allow_guest_checkout": True,
            "allow_customer_accounts": False,
            "delivery_enabled": True, "pickup_enabled": True}
    for module in (accounts, storefront):
        monkeypatch.setattr(module, "_load_published_shop", lambda slug: (shop, "branch"))
    return shop


@pytest.mark.parametrize("method,path", [
    ("post", "register"), ("post", "login"), ("post", "password/forgot"),
    ("post", "password/reset"), ("get", "me"), ("get", "orders"),
    ("get", "addresses"),
])
def test_account_endpoints_refuse_when_the_shop_switched_accounts_off(
    monkeypatch, method, path
):
    _accounts_off(monkeypatch)
    session = _Session()
    _use(monkeypatch, session)
    response = getattr(app.test_client(), method)(
        f"/api/storefront/agro/account/{path}", json={}
    )
    assert response.status_code == 403
    assert "does not use customer accounts" in response.get_json()["message"]
    assert not session.calls


def test_an_old_token_does_not_link_orders_when_accounts_are_off(monkeypatch):
    _accounts_off(monkeypatch)
    # No handler for the token lookup: it must not even be attempted.
    session = _Session()
    _use(monkeypatch, session)
    token = customer_auth.issue_token(CUSTOMER_ID, SHOP_ID, "hash")
    response = app.test_client().post(
        "/api/storefront/agro/orders",
        headers={"Authorization": f"Bearer {token}"},
        json={"customer": {"name": "", "phone": ""}, "items": []},
    )
    # Not a 401 "session expired": the token was ignored and it was treated as
    # a guest order, which then failed ordinary validation.
    assert response.status_code == 400
    assert not session.ran("FROM public.customers c")
