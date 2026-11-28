import pytest
from uuid import UUID

import validators as v


def test_clean_text():
    assert v.clean_text("  hi ", "name", 10) == "hi"
    assert v.clean_text("   ", "name", 10) is None
    assert v.clean_text(None, "name", 10) is None
    with pytest.raises(v.ValidationError):
        v.clean_text("", "name", 10, required=True)
    with pytest.raises(v.ValidationError):
        v.clean_text("x" * 11, "name", 10)
    with pytest.raises(v.ValidationError):
        v.clean_text(5, "name", 10)


def test_clean_email():
    assert v.clean_email("  Staff@Shop.CO.ke ") == "staff@shop.co.ke"
    for bad in ("nope", "a@b", "a b@c.com", "", None):
        with pytest.raises(v.ValidationError):
            v.clean_email(bad)
    assert v.clean_email(None, required=False) is None


def test_clean_phone_and_url():
    assert v.clean_phone("+254 700 000 000") == "+254 700 000 000"
    with pytest.raises(v.ValidationError):
        v.clean_phone("call me")
    assert v.clean_url("https://x.co/a.png", "logo") == "https://x.co/a.png"
    for bad in ("javascript:alert(1)", "ftp://x", "x.co"):
        with pytest.raises(v.ValidationError):
            v.clean_url(bad, "logo")


def test_clean_slug():
    assert v.clean_slug("My-Shop") == "my-shop"
    for bad in ("my shop", "-a", "a--b", "a_b"):
        with pytest.raises(v.ValidationError):
            v.clean_slug(bad)


def test_clean_number_ranges():
    assert v.clean_number("1.5", "latitude", -90, 90) == 1.5
    assert v.clean_number("", "latitude", -90, 90) is None
    for bad in (91, "abc", True, float("nan")):
        with pytest.raises(v.ValidationError):
            v.clean_number(bad, "latitude", -90, 90)


def test_require_bool_rejects_truthy_strings():
    assert v.require_bool(True, "is_active") is True
    for bad in ("true", 1, None):
        with pytest.raises(v.ValidationError):
            v.require_bool(bad, "is_active")


def test_uuid_helpers():
    u = "3f2b8c1e-9d4a-4f6b-8a1c-2e7d5b9a0c11"
    assert v.parse_uuid(u) == UUID(u)
    with pytest.raises(v.ValidationError):
        v.parse_uuid("not-a-uuid")
    assert v.parse_uuid_list([u, u]) == [UUID(u)]          # de-duplicated
    with pytest.raises(v.ValidationError):
        v.parse_uuid_list([])
    assert v.parse_uuid_list([], allow_empty=True) == []
    with pytest.raises(v.ValidationError):
        v.parse_uuid_list("x")
    with pytest.raises(v.ValidationError):
        v.parse_uuid_list([u, "bad"])
