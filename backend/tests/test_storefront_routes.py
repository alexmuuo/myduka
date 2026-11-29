import os
from decimal import Decimal

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg://test:test@127.0.0.1:5432/myduka_test",
)
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_ANON_KEY", "test-anon-key")

import pytest

from app import app
import routes.storefront_routes as storefront
from routes.storefront_routes import (
    clean_text,
    normalize_phone,
    normalize_slug,
    order_error_message,
    parse_money,
    parse_page,
    parse_quantity,
    serialize_product,
    validate_order,
    ordering_conflict,
    validate_settings,
)


@pytest.mark.parametrize("value", ["my-shop", "agro2", "a1b", "x" * 40])
def test_valid_slugs(value):
    assert normalize_slug(value) == value


@pytest.mark.parametrize(
    "value",
    ["", "ab", "-shop", "shop-", "My Shop", "shop_name", "a/b", "x" * 41,
     None, 12, "../etc", "shop%20"],
)
def test_invalid_slugs(value):
    assert normalize_slug(value) is None


def test_slug_is_lowercased_and_trimmed():
    assert normalize_slug("  My-Shop ") == "my-shop"


def test_clean_text():
    assert clean_text(None, 5) is None
    assert clean_text("   ", 5) is None
    assert clean_text(" hi ", 5) == "hi"
    assert clean_text("toolong", 5) is False
    assert clean_text(5, 5) is False


def test_parse_money():
    assert parse_money("10.50") == Decimal("10.50")
    assert parse_money(0) == Decimal("0")
    for bad in (-1, "abc", "1.234", None, "", True, "NaN", "Infinity"):
        assert parse_money(bad) is None


def test_validate_settings_accepts_good_input():
    changes, problem = validate_settings({
        "store_name": " Agro Shop ",
        "slug": "Agro-Shop",
        "primary_color": "#AABBCC",
        "is_published": False,
        "minimum_order_amount": "250",
        "logo_url": "https://example.com/logo.png",
        "fulfilment_branch_id": None,
    })
    assert problem is None
    assert changes["store_name"] == "Agro Shop"
    assert changes["slug"] == "agro-shop"
    assert changes["primary_color"] == "#aabbcc"
    assert changes["minimum_order_amount"] == Decimal("250")
    assert changes["fulfilment_branch_id"] is None


@pytest.mark.parametrize(
    "payload",
    [
        {"slug": "A"},
        {"primary_color": "red"},
        {"is_published": "yes"},
        {"minimum_order_amount": -5},
        {"logo_url": "http://example.com/x.png"},
        {"logo_url": "javascript:alert(1)"},
        {"contact_email": "nope"},
        {"fulfilment_branch_id": "not-a-uuid"},
        {"store_name": "x" * 121},
    ],
)
def test_validate_settings_rejects_bad_input(payload):
    changes, problem = validate_settings(payload)
    assert changes is None
    assert problem


def test_validate_settings_ignores_unknown_and_protected_fields():
    changes, problem = validate_settings({
        "business_id": "someone-else",
        "id": "x",
        "store_name": "Ok",
    })
    assert problem is None
    assert changes == {"store_name": "Ok"}


def _row(**overrides):
    row = {
        "id": "p1", "name": "Maize seed", "description": None,
        "image_url": None, "unit": "kg", "category_id": None,
        "category_name": None, "price": Decimal("120.00"),
        "available_quantity": Decimal("4"),
    }
    row.update(overrides)
    return row


def test_in_stock_product_shows_batch_price_and_quantity():
    product = serialize_product(_row())
    assert product["in_stock"] is True
    assert product["price"] == Decimal("120.00")
    assert product["available_quantity"] == Decimal("4")


def test_out_of_stock_product_hides_price():
    product = serialize_product(_row(available_quantity=Decimal("0")))
    assert product["in_stock"] is False
    assert product["price"] is None


def test_fully_reserved_or_unpriced_product_is_not_for_sale():
    assert serialize_product(_row(price=None))["in_stock"] is False
    assert serialize_product(_row(available_quantity=None))["in_stock"] is False


def test_public_product_never_exposes_cost_fields():
    product = serialize_product(_row(buying_price=Decimal("50"), quantity=9))
    assert not {"buying_price", "cost", "quantity", "business_id"} & set(product)


def test_page_limits_are_clamped():
    class Args(dict):
        def get(self, key, default=None, type=None):
            value = super().get(key, default)
            return type(value) if type and value is not None else value

    assert parse_page(Args(limit="9999", offset="-4")) == (100, 0)
    assert parse_page(Args(limit="0")) == (1, 0)
    assert parse_page(Args()) == (24, 0)


def test_storefront_routes_are_registered():
    routes = {
        (rule.rule, method)
        for rule in app.url_map.iter_rules()
        for method in rule.methods
    }
    for expected in [
        ("/api/storefront/<slug>", "GET"),
        ("/api/storefront/<slug>/products", "GET"),
        ("/api/storefront/<slug>/products/<uuid:product_id>", "GET"),
        ("/api/storefront/<slug>/categories", "GET"),
        ("/api/businesses/<uuid:business_id>/storefront", "GET"),
        ("/api/businesses/<uuid:business_id>/storefront", "PUT"),
    ]:
        assert expected in routes


def test_invalid_slug_is_404_without_touching_the_database():
    client = app.test_client()
    for path in ("/api/storefront/-bad-", "/api/storefront/A", "/api/storefront/x/products"):
        response = client.get(path)
        assert response.status_code == 404


def test_owner_settings_require_sign_in():
    client = app.test_client()
    business = "11111111-1111-1111-1111-111111111111"
    assert client.get(f"/api/businesses/{business}/storefront").status_code == 401
    assert client.put(
        f"/api/businesses/{business}/storefront", json={"store_name": "x"}
    ).status_code == 401


# ---------------------------------------------------------------------------
# Order placement
# ---------------------------------------------------------------------------

SHOP = {"delivery_enabled": True, "pickup_enabled": True}
PRODUCT = "11111111-1111-1111-1111-111111111111"


def _order(**overrides):
    order = {
        "customer": {"name": "Jane", "phone": "0712 345 678"},
        "order_type": "pickup",
        "payment_method": "cash",
        "items": [{"product_id": PRODUCT, "quantity": 2}],
    }
    order.update(overrides)
    return order


@pytest.mark.parametrize(
    "raw, expected",
    [
        ("0712345678", "254712345678"),
        ("+254 712-345-678", "254712345678"),
        ("254712345678", "254712345678"),
        ("(0712) 345678", "254712345678"),
        ("12345678", None),
        ("abc", None),
        ("", None),
        (None, None),
        ("1" * 16, None),
    ],
)
def test_normalize_phone(raw, expected):
    assert normalize_phone(raw) == expected


def test_parse_quantity():
    assert parse_quantity("2.5") == Decimal("2.5")
    assert parse_quantity(3) == Decimal("3")
    for bad in (0, -1, "x", None, "", True, "0.0001", 100001, "NaN"):
        assert parse_quantity(bad) is None


def test_valid_order_is_normalised_and_ignores_client_prices():
    payload = _order(
        items=[{"product_id": PRODUCT, "quantity": "2", "unit_price": 1, "price": 1}],
        total=1,
    )
    order, problem = validate_order(payload, SHOP)
    assert problem is None
    assert order["customer_phone"] == "254712345678"
    assert order["items"] == [{"product_id": PRODUCT, "quantity": "2"}]
    assert order["delivery_address"] is None
    assert not {"unit_price", "price", "total"} & set(order)


def test_delivery_requires_a_location_and_is_kept_when_given():
    _, problem = validate_order(_order(order_type="delivery"), SHOP)
    assert "delivery location" in problem
    order, problem = validate_order(
        _order(order_type="delivery", delivery_location=" Ngong Rd "), SHOP
    )
    assert problem is None
    assert order["delivery_address"] == "Ngong Rd"


@pytest.mark.parametrize(
    "payload",
    [
        None,
        [],
        _order(customer=None),
        _order(customer={"name": "", "phone": "0712345678"}),
        _order(customer={"name": "J", "phone": "123"}),
        _order(customer={"name": "J", "phone": "0712345678", "email": "nope"}),
        _order(order_type="courier"),
        _order(payment_method="mpesa"),
        _order(items=[]),
        _order(items="x"),
        _order(items=[{"product_id": "bad", "quantity": 1}]),
        _order(items=[{"product_id": PRODUCT, "quantity": 0}]),
        _order(items=[{"product_id": PRODUCT, "quantity": 1}] * 2),
        _order(items=[{"product_id": PRODUCT, "quantity": 1}] * 51),
        _order(notes="x" * 501),
    ],
)
def test_invalid_orders_are_rejected(payload):
    order, problem = validate_order(payload, SHOP)
    assert order is None
    assert problem


def test_disabled_fulfilment_modes_are_rejected():
    _, problem = validate_order(
        _order(order_type="delivery", delivery_location="x"),
        {"delivery_enabled": False, "pickup_enabled": True},
    )
    assert "delivery" in problem
    _, problem = validate_order(
        _order(), {"delivery_enabled": True, "pickup_enabled": False}
    )
    assert "pickup" in problem


def test_only_order_prefixed_database_errors_reach_customers():
    class Wrapped(Exception):
        orig = Exception("ORDER: Not enough stock for Seed.\nCONTEXT: line 5")

    assert order_error_message(Wrapped()) == "Not enough stock for Seed."
    assert order_error_message(Exception("connection refused host=db")) is None


class _FakeSession:
    def __init__(self, error=None):
        self.error = error
        self.rolled_back = False

    def execute(self, *args, **kwargs):
        raise self.error

    def commit(self):
        pass

    def rollback(self):
        self.rolled_back = True

    def remove(self):
        pass


def _open_shop(monkeypatch, **overrides):
    shop = {
        "business_id": "b", "allow_guest_checkout": True,
        "delivery_enabled": True, "pickup_enabled": True,
    }
    shop.update(overrides)
    monkeypatch.setattr(
        storefront, "_load_published_shop", lambda slug: (shop, "branch-1")
    )


def test_order_endpoint_guards(monkeypatch):
    client = app.test_client()
    url = "/api/storefront/agro/orders"

    monkeypatch.setattr(storefront, "_load_published_shop", lambda slug: (None, None))
    assert client.post(url, json=_order()).status_code == 404

    monkeypatch.setattr(
        storefront, "_load_published_shop",
        lambda slug: ({"allow_guest_checkout": True}, None),
    )
    assert client.post(url, json=_order()).status_code == 409

    _open_shop(monkeypatch, allow_guest_checkout=False)
    assert client.post(url, json=_order()).status_code == 401

    _open_shop(monkeypatch)
    assert client.post(url, json=_order(order_type="courier")).status_code == 400
    assert client.post(url, data="not json").status_code == 400


def test_stock_conflicts_are_reported_but_internal_errors_are_hidden(monkeypatch):
    client = app.test_client()
    url = "/api/storefront/agro/orders"
    _open_shop(monkeypatch)

    class Conflict(Exception):
        orig = Exception("ORDER: Not enough stock for Seed. Please reduce it.")

    session = _FakeSession(Conflict())
    monkeypatch.setattr(storefront.db, "session", session)
    response = client.post(url, json=_order())
    assert response.status_code == 409
    assert "Not enough stock for Seed" in response.get_json()["message"]
    assert session.rolled_back

    monkeypatch.setattr(
        storefront.db, "session", _FakeSession(Exception("password=secret host=db"))
    )
    response = client.post(url, json=_order())
    assert response.status_code == 500
    assert "secret" not in response.get_data(as_text=True)


def test_order_route_is_registered():
    assert any(
        rule.rule == "/api/storefront/<slug>/orders" and "POST" in rule.methods
        for rule in app.url_map.iter_rules()
    )


def test_customer_accounts_switch_is_a_validated_boolean():
    changes, problem = validate_settings({"allow_customer_accounts": False})
    assert problem is None and changes == {"allow_customer_accounts": False}
    for bad in ("no", 0, None):
        _changes, problem = validate_settings({"allow_customer_accounts": bad})
        assert problem and "allow_customer_accounts" in problem


def test_customers_must_keep_one_way_to_order():
    assert ordering_conflict(
        {"allow_customer_accounts": False, "allow_guest_checkout": False}
    )
    assert ordering_conflict(
        {"allow_customer_accounts": False, "allow_guest_checkout": True}
    ) is None
    assert ordering_conflict(
        {"allow_customer_accounts": True, "allow_guest_checkout": False}
    ) is None
    assert ordering_conflict({}) is None


def test_public_shop_payload_reports_whether_accounts_are_offered():
    base = {
        "slug": "agro", "store_name": "Agro", "business_name": "Agro Ltd",
        "store_description": None, "logo_url": None, "banner_url": None,
        "primary_color": "#000000", "secondary_color": "#ffffff",
        "contact_phone": None, "contact_email": None,
        "allow_guest_checkout": True, "delivery_enabled": True,
        "pickup_enabled": True, "minimum_order_amount": None,
    }
    assert storefront._shop_payload({**base, "allow_customer_accounts": False}, "b")[
        "allow_customer_accounts"] is False
    assert storefront._shop_payload({**base, "allow_customer_accounts": True}, "b")[
        "allow_customer_accounts"] is True
    # A shop row from before the switch existed still offers accounts.
    assert storefront._shop_payload(base, "b")["allow_customer_accounts"] is True
