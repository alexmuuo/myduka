"""Business list and suspend/reactivate for the Super Admin.

A suspended business (is_active = false) is blocked at sign-in checks, its
public shop disappears, and staff invitations stop working; reactivating it
restores everything, because no data is touched.
"""
from sqlalchemy import text

DEFAULT_PER_PAGE = 20
MAX_PER_PAGE = 50
STATUS_FILTERS = ("all", "active", "suspended")

_ONLINE_IN = "'confirmed', 'processing', 'ready', 'dispatched', 'delivered'"


def parse_page(raw):
    try:
        return max(1, int(raw))
    except (TypeError, ValueError):
        return 1


def parse_per_page(raw):
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return DEFAULT_PER_PAGE
    return max(1, min(MAX_PER_PAGE, value))


def parse_status(raw):
    value = str(raw or "all").strip().lower()
    return value if value in STATUS_FILTERS else "all"


def clean_search(raw):
    return " ".join(str(raw or "").split())[:100]


def like_pattern(search):
    """ILIKE pattern for a plain-text search; % _ and \\ are matched literally."""
    escaped = search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


LIST_SQL = text(f"""
    SELECT b.id, b.name, b.slug, b.email, b.phone, b.city, b.country,
           b.is_active, b.created_at,
           sub.plan, sub.status AS subscription_status,
           (SELECT count(*) FROM public.branches br WHERE br.business_id = b.id) AS branches,
           (SELECT count(*) FROM public.business_members m
             WHERE m.business_id = b.id AND m.is_active IS TRUE) AS members,
           (SELECT count(*) FROM public.products p WHERE p.business_id = b.id) AS products,
           COALESCE((SELECT sum(s.total_amount) FROM public.pos_sales s
                      WHERE s.business_id = b.id AND s.status = 'completed'
                        AND s.sold_at >= now() - interval '30 days'), 0)
         + COALESCE((SELECT sum(o.total_amount) FROM public.online_orders o
                      WHERE o.business_id = b.id AND o.order_status IN ({_ONLINE_IN})
                        AND o.placed_at >= now() - interval '30 days'), 0) AS revenue_30d,
           GREATEST(
             (SELECT max(s.sold_at) FROM public.pos_sales s
               WHERE s.business_id = b.id AND s.status = 'completed'),
             (SELECT max(o.placed_at) FROM public.online_orders o
               WHERE o.business_id = b.id AND o.order_status IN ({_ONLINE_IN}))
           ) AS last_sale_at,
           EXISTS (SELECT 1 FROM public.storefront_settings st
                    WHERE st.business_id = b.id AND st.is_published IS TRUE) AS shop_published,
           count(*) OVER () AS total
    FROM public.businesses b
    LEFT JOIN LATERAL (
      SELECT s.plan, s.status FROM public.subscriptions s
      WHERE s.business_id = b.id ORDER BY s.created_at DESC LIMIT 1
    ) sub ON TRUE
    WHERE (:search = '' OR b.name ILIKE :pattern ESCAPE '\\'
           OR b.slug ILIKE :pattern ESCAPE '\\' OR b.email ILIKE :pattern ESCAPE '\\')
      AND (:status = 'all'
           OR (:status = 'active' AND b.is_active IS TRUE)
           OR (:status = 'suspended' AND b.is_active IS NOT TRUE))
    ORDER BY b.created_at DESC, b.name
    LIMIT :limit OFFSET :offset
""")

FIND_SQL = text("""
    SELECT id, name, is_active FROM public.businesses WHERE id = :business_id FOR UPDATE
""")

SET_ACTIVE_SQL = text("""
    UPDATE public.businesses SET is_active = :is_active, updated_at = now()
    WHERE id = :business_id
""")

AUDIT_SQL = text("""
    INSERT INTO public.business_audit_logs
      (business_id, user_id, action, entity_type, entity_id, old_values, new_values)
    VALUES
      (:business_id, :user_id, :action, 'business', :business_id,
       CAST(:old_values AS jsonb), CAST(:new_values AS jsonb))
""")


def list_businesses(session, search="", status="all", page=1, per_page=DEFAULT_PER_PAGE):
    search = clean_search(search)
    page = parse_page(page)
    per_page = parse_per_page(per_page)
    rows = session.execute(
        LIST_SQL,
        {
            "search": search,
            "pattern": like_pattern(search),
            "status": parse_status(status),
            "limit": per_page,
            "offset": (page - 1) * per_page,
        },
    ).mappings().all()
    businesses = [dict(row) for row in rows]
    total = businesses[0]["total"] if businesses else 0
    for business in businesses:
        business.pop("total", None)
    return {"businesses": businesses, "total": total, "page": page, "per_page": per_page}


def set_business_active(session, business_id, is_active, actor_user_id):
    """Suspend or reactivate. Returns (business, changed) or (None, False) if missing.

    The change and its audit entry are written together; the caller commits.
    """
    import json

    row = session.execute(FIND_SQL, {"business_id": business_id}).mappings().first()
    if not row:
        return None, False
    business = dict(row)
    if bool(business["is_active"]) == bool(is_active):
        return business, False
    session.execute(SET_ACTIVE_SQL, {"business_id": business_id, "is_active": bool(is_active)})
    session.execute(
        AUDIT_SQL,
        {
            "business_id": business_id,
            "user_id": actor_user_id,
            "action": "business_reactivated" if is_active else "business_suspended",
            "old_values": json.dumps({"is_active": bool(business["is_active"])}),
            "new_values": json.dumps({"is_active": bool(is_active)}),
        },
    )
    business["is_active"] = bool(is_active)
    return business, True
