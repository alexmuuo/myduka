"""
Best-effort email alert to the shop when a new online order is placed.

Runs after the order has been committed and must never fail or delay the
customer's order: every error is logged and swallowed. It does nothing
until the MAIL_* settings are configured (see mailer.py).
"""

import logging

from sqlalchemy import text

import mailer
from extensions import db


logger = logging.getLogger("myduka.order_notifications")


def build_alert(shop, order):
    """Returns (subject, body) for a new-order email. Pure; no cost data."""
    store = shop.get("store_name") or shop.get("business_name") or "your shop"
    kind = "Delivery" if order.get("order_type") == "delivery" else "Pickup"
    lines = [
        "{} x {} = KES {}".format(
            item["product_name"], item["quantity"], item["line_total"]
        )
        for item in order.get("items", [])
    ]
    body = "\n".join([
        "New online order {} for {}.".format(order["order_number"], store),
        "",
        "Customer: {}".format(order["customer_name"]),
        "Phone: {}".format(order["customer_phone"]),
        "Type: {}".format(kind),
        *(["Address: {}".format(order["delivery_location"])]
          if order.get("delivery_location") else []),
        "",
        *lines,
        "",
        "Total: KES {} (pay on {})".format(
            order["total"], "delivery" if kind == "Delivery" else "pickup"
        ),
        "",
        "Open Orders in MyDuka to confirm it.",
    ])
    return "New order {} - KES {}".format(order["order_number"], order["total"]), body


def recipients_for(business_id, shop):
    """The shop contact email, else the active owners' account emails."""
    contact = (shop.get("contact_email") or "").strip()
    if contact:
        return [contact]
    rows = db.session.execute(
        text("""
            SELECT DISTINCT p.email
            FROM public.business_members bm
            JOIN public.profiles p ON p.id = bm.user_id
            WHERE bm.business_id = :business_id
              AND bm.is_active IS TRUE
              AND bm.role = 'owner'
              AND p.email IS NOT NULL
        """),
        {"business_id": business_id},
    ).all()
    return [row[0] for row in rows]


def notify_new_order(shop, order):
    try:
        if not mailer.mail_configured():
            return
        subject, body = build_alert(shop, order)
        for address in recipients_for(shop["business_id"], shop):
            sent, reason = mailer.send_email(address, subject, body)
            if not sent:
                logger.warning("Order alert not sent: %s", reason)
    except Exception:
        logger.exception("Order alert failed.")
    finally:
        db.session.remove()
