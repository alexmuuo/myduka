import order_notifications as n

SHOP = {"business_id": "b1", "store_name": "Duka", "contact_email": "s@x.co"}
ORDER = {
    "order_number": "ON-000001", "customer_name": "Amina",
    "customer_phone": "254712345678", "order_type": "delivery",
    "delivery_location": "Kilimani", "total": "300.00",
    "items": [{"product_name": "Milk", "quantity": 2, "line_total": "300.00"}],
}


def test_alert_text_has_order_details_and_no_cost():
    subject, body = n.build_alert(SHOP, ORDER)
    assert "ON-000001" in subject and "300.00" in subject
    for part in ("Amina", "254712345678", "Kilimani", "Milk x 2", "pay on delivery"):
        assert part in body
    assert "cost" not in body.lower()


def test_pickup_wording():
    _, body = n.build_alert(SHOP, {**ORDER, "order_type": "pickup", "delivery_location": None})
    assert "Pickup" in body and "Address" not in body


def test_nothing_sent_when_unconfigured(monkeypatch):
    calls = []
    monkeypatch.setattr(n.mailer, "mail_configured", lambda: False)
    monkeypatch.setattr(n.mailer, "send_email", lambda *a: calls.append(a))
    monkeypatch.setattr(n.db.session, "remove", lambda: None)
    n.notify_new_order(SHOP, ORDER)
    assert calls == []


def test_sends_to_contact_and_swallows_failures(monkeypatch):
    sent = []
    monkeypatch.setattr(n.mailer, "mail_configured", lambda: True)
    monkeypatch.setattr(n.db.session, "remove", lambda: None)
    monkeypatch.setattr(n.mailer, "send_email", lambda to, s, b: (sent.append(to) or (False, "down")))
    n.notify_new_order(SHOP, ORDER)
    assert sent == ["s@x.co"]

    def boom(*a):
        raise RuntimeError("x")
    monkeypatch.setattr(n.mailer, "send_email", boom)
    n.notify_new_order(SHOP, ORDER)  # must not raise
