"""In-app alert preferences and counts for the business admin navbar.

The owner chooses which alerts to see under Settings > Notification
preferences. Anything not yet chosen counts as on, as in the defaults.
"""
from sqlalchemy import text

PREFERENCE_SQL = text("""
    SELECT settings -> 'notifications' ->> :key FROM public.business_settings
    WHERE business_id = :business_id
""")

LOW_STOCK_SQL = text("""
    SELECT count(*) FROM public.branch_product_stock st
    JOIN public.products p ON p.id = st.product_id AND p.business_id = st.business_id
    JOIN public.branches b ON b.id = st.branch_id AND b.business_id = st.business_id
    WHERE st.business_id = :business_id
      AND p.is_active IS TRUE AND b.is_active IS TRUE
      AND st.reorder_level > 0 AND st.quantity <= st.reorder_level
      AND (CAST(:branch_ids AS uuid[]) IS NULL OR st.branch_id = ANY(CAST(:branch_ids AS uuid[])))
""")


def preference_enabled(session, business_id, key):
    row = session.execute(
        PREFERENCE_SQL, {"business_id": business_id, "key": key}
    ).first()
    return not (row and row[0] == "false")


def low_stock_count(session, business_id, branch_ids=None):
    return int(session.execute(
        LOW_STOCK_SQL,
        {"business_id": business_id,
         "branch_ids": None if branch_ids is None else list(branch_ids)},
    ).scalar() or 0)


def navbar_alerts(session, business_id, can_see_stock, branch_ids=None):
    """What the navbar may show. A count is None when it is switched off or the
    member cannot see stock, so the page can tell 'zero' from 'hidden'."""
    new_orders = preference_enabled(session, business_id, "newOrderNotification")
    low_stock = (
        preference_enabled(session, business_id, "lowStockNotification")
        and can_see_stock
    )
    return {
        "new_orders": {"enabled": new_orders},
        "low_stock": {
            "enabled": low_stock,
            "count": low_stock_count(session, business_id, branch_ids) if low_stock else None,
        },
    }
