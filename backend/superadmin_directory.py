"""Read-only platform directories for the Super Admin: users, subscriptions and
the audit trail. Searches treat % and _ literally, and paging is bounded.
"""
from sqlalchemy import text

from superadmin_businesses import (
    DEFAULT_PER_PAGE,
    clean_search,
    like_pattern,
    parse_page,
    parse_per_page,
)

TRIAL_WARNING_DAYS = 7
ACTION_CHOICES_LIMIT = 100


def _paging(page, per_page):
    page = parse_page(page)
    per_page = parse_per_page(per_page)
    return page, per_page, (page - 1) * per_page


def _page_payload(key, rows, page, per_page, **extra):
    items = [dict(row) for row in rows]
    total = items[0]["total"] if items else 0
    for item in items:
        item.pop("total", None)
    return {key: items, "total": total, "page": page, "per_page": per_page, **extra}


USERS_SQL = text("""
    SELECT p.id, p.full_name, p.email, p.phone, p.created_at,
           EXISTS (SELECT 1 FROM public.platform_admins a
                    WHERE a.user_id = p.id AND a.is_active IS TRUE) AS is_platform_admin,
           COALESCE((
             SELECT jsonb_agg(jsonb_build_object(
                      'business_id', b.id, 'business', b.name,
                      'role', m.role, 'is_active', m.is_active) ORDER BY b.name)
             FROM public.business_members m
             JOIN public.businesses b ON b.id = m.business_id
             WHERE m.user_id = p.id), '[]'::jsonb) AS memberships,
           count(*) OVER () AS total
    FROM public.profiles p
    WHERE (:search = '' OR p.full_name ILIKE :pattern ESCAPE '\\'
           OR p.email ILIKE :pattern ESCAPE '\\' OR p.phone ILIKE :pattern ESCAPE '\\')
    ORDER BY p.created_at DESC, p.id
    LIMIT :limit OFFSET :offset
""")


def list_users(session, search="", page=1, per_page=DEFAULT_PER_PAGE):
    search = clean_search(search)
    page, per_page, offset = _paging(page, per_page)
    rows = session.execute(
        USERS_SQL,
        {"search": search, "pattern": like_pattern(search),
         "limit": per_page, "offset": offset},
    ).mappings().all()
    return _page_payload("users", rows, page, per_page)


SUBSCRIPTIONS_SQL = text("""
    SELECT s.id, s.business_id, b.name AS business_name, b.is_active AS business_active,
           s.plan, s.status, s.trial_ends_at, s.current_period_end, s.created_at,
           (s.status = 'trial' AND s.trial_ends_at IS NOT NULL
            AND s.trial_ends_at < now() + (:warning_days * interval '1 day')) AS trial_ending_soon,
           count(*) OVER () AS total
    FROM public.subscriptions s
    JOIN public.businesses b ON b.id = s.business_id
    WHERE (:status = '' OR s.status = :status)
      AND (:plan = '' OR s.plan = :plan)
      AND (:search = '' OR b.name ILIKE :pattern ESCAPE '\\')
    ORDER BY s.created_at DESC, b.name
    LIMIT :limit OFFSET :offset
""")

SUBSCRIPTION_SUMMARY_SQL = text("""
    SELECT COALESCE(plan, 'none') AS plan, COALESCE(status, 'unknown') AS status,
           count(*) AS businesses,
           count(*) FILTER (WHERE status = 'trial' AND trial_ends_at IS NOT NULL
                            AND trial_ends_at < now() + (:warning_days * interval '1 day')) AS trials_ending_soon
    FROM public.subscriptions
    GROUP BY 1, 2
    ORDER BY count(*) DESC, 1, 2
""")


def list_subscriptions(session, search="", status="", plan="", page=1, per_page=DEFAULT_PER_PAGE):
    search = clean_search(search)
    status = clean_search(status).lower()
    plan = clean_search(plan).lower()
    page, per_page, offset = _paging(page, per_page)
    rows = session.execute(
        SUBSCRIPTIONS_SQL,
        {"search": search, "pattern": like_pattern(search), "status": status,
         "plan": plan, "warning_days": TRIAL_WARNING_DAYS,
         "limit": per_page, "offset": offset},
    ).mappings().all()
    summary = [
        dict(row)
        for row in session.execute(
            SUBSCRIPTION_SUMMARY_SQL, {"warning_days": TRIAL_WARNING_DAYS}
        ).mappings().all()
    ]
    return _page_payload("subscriptions", rows, page, per_page, summary=summary)


AUDIT_SQL = text("""
    SELECT l.id, l.created_at, l.action, l.entity_type, l.entity_id,
           l.old_values, l.new_values,
           b.id AS business_id, b.name AS business_name,
           u.full_name AS actor_name, u.email AS actor_email,
           count(*) OVER () AS total
    FROM public.business_audit_logs l
    LEFT JOIN public.businesses b ON b.id = l.business_id
    LEFT JOIN public.profiles u ON u.id = l.user_id
    WHERE (:action = '' OR l.action = :action)
      AND (:search = '' OR b.name ILIKE :pattern ESCAPE '\\'
           OR u.email ILIKE :pattern ESCAPE '\\' OR u.full_name ILIKE :pattern ESCAPE '\\'
           OR l.action ILIKE :pattern ESCAPE '\\')
    ORDER BY l.created_at DESC, l.id
    LIMIT :limit OFFSET :offset
""")

AUDIT_ACTIONS_SQL = text("""
    SELECT DISTINCT action FROM public.business_audit_logs
    ORDER BY action LIMIT :limit
""")


def list_audit_logs(session, search="", action="", page=1, per_page=DEFAULT_PER_PAGE):
    search = clean_search(search)
    action = clean_search(action)
    page, per_page, offset = _paging(page, per_page)
    rows = session.execute(
        AUDIT_SQL,
        {"search": search, "pattern": like_pattern(search), "action": action,
         "limit": per_page, "offset": offset},
    ).mappings().all()
    actions = [
        row["action"]
        for row in session.execute(
            AUDIT_ACTIONS_SQL, {"limit": ACTION_CHOICES_LIMIT}
        ).mappings().all()
    ]
    return _page_payload("logs", rows, page, per_page, actions=actions)
