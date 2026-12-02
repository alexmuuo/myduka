import uuid

from routes.inventory_routes import parse_adjustment_payload

BRANCH = str(uuid.uuid4())
PRODUCT = str(uuid.uuid4())
BATCH = str(uuid.uuid4())


def payload(**overrides):
    body = {
        "branch_id": BRANCH,
        "adjustment_type": "correction",
        "reason": "Stock count",
        "items": [
            {"product_id": PRODUCT, "batch_id": BATCH, "quantity_change": "-2.5"}
        ],
    }
    body.update(overrides)
    return body


def test_a_valid_request_is_cleaned_for_the_database():
    clean, err = parse_adjustment_payload(payload(reference="  CNT-1 "))

    assert err is None
    assert str(clean["branch_id"]) == BRANCH
    assert clean["movement_type"] == "correction"
    assert clean["reason"] == "Stock count"
    assert clean["reference"] == "CNT-1"
    assert clean["items"] == [
        {"product_id": PRODUCT, "batch_id": BATCH, "quantity_change": "-2.5"}
    ]


def test_increases_and_decreases_are_both_accepted():
    for change in ("4", "-4", "0.001"):
        clean, err = parse_adjustment_payload(payload(items=[
            {"product_id": PRODUCT, "batch_id": BATCH, "quantity_change": change}
        ]))
        assert err is None, change


def test_a_body_that_is_not_an_object_is_refused():
    assert parse_adjustment_payload(None)[1] == "A valid JSON request body is required."
    assert parse_adjustment_payload([1])[1] == "A valid JSON request body is required."


def test_branch_type_and_reason_are_required():
    assert "branch" in parse_adjustment_payload(payload(branch_id="nope"))[1]
    assert "kind of adjustment" in parse_adjustment_payload(payload(adjustment_type="sale"))[1]
    assert "reason" in parse_adjustment_payload(payload(reason=None))[1]
    assert "reason" in parse_adjustment_payload(payload(reason="  ab "))[1]
    assert "300" in parse_adjustment_payload(payload(reason="x" * 301))[1]


def test_items_are_required_and_checked():
    assert "At least one item" in parse_adjustment_payload(payload(items=[]))[1]
    assert "At least one item" in parse_adjustment_payload(payload(items="x"))[1]
    assert "Item 1 is invalid" in parse_adjustment_payload(payload(items=["x"]))[1]
    assert "choose a product and a batch" in parse_adjustment_payload(payload(items=[
        {"product_id": PRODUCT, "quantity_change": "1"}
    ]))[1]


def test_quantities_must_be_real_non_zero_numbers():
    def refuse(change):
        return parse_adjustment_payload(payload(items=[
            {"product_id": PRODUCT, "batch_id": BATCH, "quantity_change": change}
        ]))[1]

    assert "cannot be zero" in refuse("0")
    assert "number" in refuse("abc")
    assert "required" in refuse(True)
    assert "number" in refuse("NaN")
    assert "3 decimal places" in refuse("1.1234")
    assert "out of range" in refuse("-9999999999")


def test_the_same_batch_cannot_appear_twice():
    item = {"product_id": PRODUCT, "batch_id": BATCH, "quantity_change": "-1"}
    assert "only once" in parse_adjustment_payload(payload(items=[item, item]))[1]


def test_damaged_stock_can_only_be_removed():
    err = parse_adjustment_payload(payload(
        adjustment_type="damage",
        items=[{"product_id": PRODUCT, "batch_id": BATCH, "quantity_change": "2"}],
    ))[1]
    assert "only be removed" in err

    clean, err = parse_adjustment_payload(payload(
        adjustment_type="damage",
        items=[{"product_id": PRODUCT, "batch_id": BATCH, "quantity_change": "-2"}],
    ))
    assert err is None


def test_too_many_items_are_refused():
    items = [
        {"product_id": PRODUCT, "batch_id": str(uuid.uuid4()), "quantity_change": "-1"}
        for _ in range(201)
    ]
    assert "more than 200" in parse_adjustment_payload(payload(items=items))[1]
