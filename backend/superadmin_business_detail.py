"""One business as the Super Admin sees it: profile, plan, branches, staff,
recent sales and the audit entries about it. Read-only."""
from sqlalchemy import text

_ONLINE_IN = "'confirmed', 'processing', 'ready', 'dispatched', 'delivered'"

BUSINESS_SQL = text("""
    SELECT b.id, b.name, b.slug, b.email, b.phone, b.address, b.city, b.region,
           b.country, b.website, b.description, b.is_active, b.created_at,
           st.slug AS shop_slug, COALESCE(st.is_published, false) AS shop_published,
           COALESCE(st.allow_customer_accounts, true) AS customer_accounts
    FROM public.businesses b
    LEFT JOIN public.storefront_settings st ON st.business_id = b.id
    WHERE b.id = :business_id
""")

SUBSCRIPTION_SQL = text("""
    SELECT plan, status, trial_ends_at, current_period_start, current_period_end
    FROM public.subscriptions WHERE business_id = :business_id
    ORDER BY created_at DESC LIMIT 1
""")

BRANCHES_SQL = text("""
    SELECT id, name, phone, address, is_main, is_active
    FROM public.branches WHERE business_id = :business_id
    ORDER BY is_main DESC, name
""")

MEMBERS_SQL = text("""
    SELECT m.user_id, m.role, m.is_active, m.created_at, p.full_name, p.email, p.phone
    FROM public.business_members m
    LEFT JOIN public.profiles p ON p.id = m.user_id
    WHERE m.business_id = :business_id
    ORDER BY m.is_active DESC, m.role, p.full_name
""")

STATS_SQL = text(f"""
    SELECT
      (SELECT count(*) FROM public.products WHERE business_id = :business_id) AS products,
      (SELECT count(*) FROM public.pos_sales
        WHERE business_id = :business_id AND status = 'completed') AS pos_sales,
      (SELECT count(*) FROM public.online_orders
        WHERE business_id = :business_id AND order_status IN ({_ONLINE_IN})) AS online_orders,
      COALESCE((SELECT sum(total_amount) FROM public.pos_sales
        WHERE business_id = :business_id AND status = 'completed'
          AND sold_at >= now() - interval '30 days'), 0) AS pos_revenue_30d,
      COALESCE((SELECT sum(total_amount) FROM public.online_orders
        WHERE business_id = :business_id AND order_status IN ({_ONLINE_IN})
          AND placed_at >= now() - interval '30 days'), 0) AS online_revenue_30d,
      COALESCE((SELECT sum(total_amount) FROM public.pos_sales
        WHERE business_id = :business_id AND status = 'completed'), 0)
      + COALESCE((SELECT sum(total_amount) FROM public.online_orders
        WHERE business_id = :business_id AND order_status IN ({_ONLINE_IN})), 0) AS revenue_total,
      (SELECT count(*) FROM public.online_orders
        WHERE business_id = :business_id AND order_status = 'pending') AS pending_orders,
      GREATEST(
        (SELECT max(sold_at) FROM public.pos_sales
          WHERE business_id = :business_id AND status = 'completed'),
        (SELECT max(placed_at) FROM public.online_orders
          WHERE business_id = :business_id AND order_status IN ({_ONLINE_IN}))
      ) AS last_sale_at
""")

LOGS_SQL = text("""
    SELECT l.id, l.created_at, l.action, l.entity_type, l.old_values, l.new_values,
           u.full_name AS actor_name, u.email AS actor_email
    FROM public.business_audit_logs l
    LEFT JOIN public.profiles u ON u.id = l.user_id
    WHERE l.business_id = :business_id
    ORDER BY l.created_at DESC, l.id
    LIMIT :limit
""")

RECENT_LOG_LIMIT = 10


def fetch_business_detail(session, business_id):
    """Everything for one business, or None if it does not exist."""
    params = {"business_id": business_id}
    business = session.execute(BUSINESS_SQL, params).mappings().first()
    if not business:
        return None

    def rows(sql, extra=None):
        return [dict(r) for r in session.execute(sql, {**params, **(extra or {})}).mappings().all()]

    subscription = session.execute(SUBSCRIPTION_SQL, params).mappings().first()
    stats = dict(session.execute(STATS_SQL, params).mappings().first() or {})
    stats["revenue_30d"] = (stats.get("pos_revenue_30d") or 0) + (stats.get("online_revenue_30d") or 0)

    return {
        "business": dict(business),
        "subscription": dict(subscription) if subscription else None,
        "branches": rows(BRANCHES_SQL),
        "members": rows(MEMBERS_SQL),
        "stats": stats,
        "logs": rows(LOGS_SQL, {"limit": RECENT_LOG_LIMIT}),
    }
