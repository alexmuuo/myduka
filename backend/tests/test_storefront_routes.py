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
from routes.storefront_routes import (
    clean_text,
    normalize_slug,
    parse_money,
    parse_page,
    serialize_product,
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
