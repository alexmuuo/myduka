"""Platform alerts for the Super Admin, worked out from live data.

Nothing is stored: each alert is a count (and a few names) from a query, so it
is always current and goes away by itself once the cause is fixed.
"""
from sqlalchemy import text

TRIAL_WARNING_DAYS = 7
NEW_BUSINESS_DAYS = 7
SAMPLE_NAMES = 5

# Each check: key, severity, title, link, and a query returning n and names.
CHECKS = (
    (
        "trial_ended", "danger", "Trials ended without a plan change",
        "/superadmin/subscriptions",
        """SELECT count(*) AS n,
                  (array_agg(b.name ORDER BY s.trial_ends_at))[1:{sample}] AS names
           FROM public.subscriptions s JOIN public.businesses b ON b.id = s.business_id
           WHERE s.status = 'trial' AND s.trial_ends_at < now()""",
    ),
    (
        "trial_ending", "warning", "Trials ending within {days} days",
        "/superadmin/subscriptions",
        """SELECT count(*) AS n,
                  (array_agg(b.name ORDER BY s.trial_ends_at))[1:{sample}] AS names
           FROM public.subscriptions s JOIN public.businesses b ON b.id = s.business_id
           WHERE s.status = 'trial' AND s.trial_ends_at >= now()
             AND s.trial_ends_at < now() + interval '{days} days'""",
    ),
    (
        "past_due", "danger", "Subscriptions past due",
        "/superadmin/subscriptions",
        """SELECT count(*) AS n,
                  (array_agg(b.name ORDER BY b.name))[1:{sample}] AS names
           FROM public.subscriptions s JOIN public.businesses b ON b.id = s.business_id
           WHERE s.status = 'past_due'""",
    ),
    (
        "suspended", "warning", "Suspended businesses",
        "/superadmin/businesses",
        """SELECT count(*) AS n,
                  (array_agg(b.name ORDER BY b.name))[1:{sample}] AS names
           FROM public.businesses b WHERE b.is_active IS FALSE""",
    ),
    (
        "open_support", "warning", "Support requests waiting for a reply",
        "/superadmin/support",
        """SELECT count(*) AS n,
                  (array_agg(t.subject ORDER BY t.last_message_at))[1:{sample}] AS names
           FROM public.support_tickets t WHERE t.status = 'open'""",
    ),
    (
        "new_businesses", "info", "New businesses in the last {new_days} days",
        "/superadmin/businesses",
        """SELECT count(*) AS n,
                  (array_agg(b.name ORDER BY b.created_at DESC))[1:{sample}] AS names
           FROM public.businesses b
           WHERE b.created_at >= now() - interval '{new_days} days'""",
    ),
)

SEVERITY_ORDER = {"danger": 0, "warning": 1, "info": 2}


def _fill(value):
    return value.format(days=TRIAL_WARNING_DAYS, new_days=NEW_BUSINESS_DAYS, sample=SAMPLE_NAMES)


def build_notifications(session):
    """Active alerts, most urgent first. Checks that find nothing are left out."""
    alerts = []
    for key, severity, title, link, sql in CHECKS:
        row = session.execute(text(_fill(sql))).mappings().first()
        count = int((row or {}).get("n") or 0)
        if not count:
            continue
        names = [name for name in ((row or {}).get("names") or []) if name]
        alerts.append({
            "id": key,
            "severity": severity,
            "title": _fill(title),
            "count": count,
            "names": names,
            "more": max(0, count - len(names)),
            "link": link,
        })
    alerts.sort(key=lambda alert: SEVERITY_ORDER[alert["severity"]])
    return {"notifications": alerts}
