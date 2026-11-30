"""Platform-wide analytics for the Super Admin.

Every number comes from the database; nothing here is an estimate.

Definitions
- POS sales: pos_sales with status 'completed' (voided sales are excluded).
- Online sales: online_orders that the shop has confirmed or taken further
  (confirmed, processing, ready, dispatched, delivered). Pending orders are not
  yet sales and cancelled ones never are.
- Revenue = POS sales + online sales, by the sale date (sold_at / placed_at).
- Active business: a business with at least one sale in the last 30 days.
"""
from sqlalchemy import text

MIN_MONTHS = 1
MAX_MONTHS = 24
DEFAULT_MONTHS = 6
TOP_LIMIT = 10

ONLINE_SALE_STATUSES = (
    "confirmed", "processing", "ready", "dispatched", "delivered",
)
_ONLINE_IN = ", ".join(f"'{s}'" for s in ONLINE_SALE_STATUSES)


def parse_months(raw):
    """Months to chart: a whole number from 1 to 24, default 6."""
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return DEFAULT_MONTHS
    return max(MIN_MONTHS, min(MAX_MONTHS, value))


TOTALS_SQL = text(f"""
    SELECT
      (SELECT count(*) FROM public.businesses) AS businesses,
      (SELECT count(*) FROM public.businesses WHERE is_active IS TRUE) AS active_accounts,
      (SELECT count(*) FROM public.profiles) AS users,
      (SELECT count(*) FROM public.storefront_settings WHERE is_published IS TRUE) AS published_shops,
      (SELECT count(*) FROM public.customers) AS customers,
      (SELECT count(*) FROM public.products) AS products,
      (SELECT count(*) FROM public.branches) AS branches,
      (SELECT COALESCE(sum(total_amount), 0) FROM public.pos_sales
        WHERE status = 'completed') AS pos_revenue,
      (SELECT count(*) FROM public.pos_sales WHERE status = 'completed') AS pos_sales,
      (SELECT COALESCE(sum(total_amount), 0) FROM public.online_orders
        WHERE order_status IN ({_ONLINE_IN})) AS online_revenue,
      (SELECT count(*) FROM public.online_orders
        WHERE order_status IN ({_ONLINE_IN})) AS online_sales,
      (SELECT count(*) FROM public.online_orders
        WHERE order_status = 'pending') AS pending_orders,
      (SELECT count(*) FROM public.businesses b
        WHERE b.is_active IS TRUE AND (
          EXISTS (SELECT 1 FROM public.pos_sales s
                   WHERE s.business_id = b.id AND s.status = 'completed'
                     AND s.sold_at >= now() - interval '30 days')
          OR EXISTS (SELECT 1 FROM public.online_orders o
                      WHERE o.business_id = b.id
                        AND o.order_status IN ({_ONLINE_IN})
                        AND o.placed_at >= now() - interval '30 days')
        )) AS businesses_selling_30d
""")

MONTHLY_SQL = text(f"""
    WITH m AS (
      SELECT generate_series(
               date_trunc('month', now()) - ((:months - 1) * interval '1 month'),
               date_trunc('month', now()),
               interval '1 month') AS month
    )
    SELECT to_char(m.month, 'YYYY-MM') AS month,
      COALESCE((SELECT sum(total_amount) FROM public.pos_sales
                 WHERE status = 'completed' AND sold_at >= m.month
                   AND sold_at < m.month + interval '1 month'), 0) AS pos_revenue,
      COALESCE((SELECT sum(total_amount) FROM public.online_orders
                 WHERE order_status IN ({_ONLINE_IN}) AND placed_at >= m.month
                   AND placed_at < m.month + interval '1 month'), 0) AS online_revenue,
      (SELECT count(*) FROM public.pos_sales
        WHERE status = 'completed' AND sold_at >= m.month
          AND sold_at < m.month + interval '1 month') AS pos_sales,
      (SELECT count(*) FROM public.online_orders
        WHERE order_status IN ({_ONLINE_IN}) AND placed_at >= m.month
          AND placed_at < m.month + interval '1 month') AS online_sales,
      (SELECT count(*) FROM public.businesses
        WHERE created_at >= m.month
          AND created_at < m.month + interval '1 month') AS new_businesses,
      (SELECT count(*) FROM public.profiles
        WHERE created_at >= m.month
          AND created_at < m.month + interval '1 month') AS new_users
    FROM m
    ORDER BY m.month
""")

TOP_BUSINESSES_SQL = text(f"""
    SELECT b.id, b.name, b.slug, b.is_active,
           COALESCE(p.total, 0) AS pos_revenue,
           COALESCE(o.total, 0) AS online_revenue,
           COALESCE(p.total, 0) + COALESCE(o.total, 0) AS revenue,
           COALESCE(p.n, 0) + COALESCE(o.n, 0) AS sales
    FROM public.businesses b
    LEFT JOIN (
      SELECT business_id, sum(total_amount) AS total, count(*) AS n
      FROM public.pos_sales
      WHERE status = 'completed' AND sold_at >= now() - interval '30 days'
      GROUP BY business_id) p ON p.business_id = b.id
    LEFT JOIN (
      SELECT business_id, sum(total_amount) AS total, count(*) AS n
      FROM public.online_orders
      WHERE order_status IN ({_ONLINE_IN})
        AND placed_at >= now() - interval '30 days'
      GROUP BY business_id) o ON o.business_id = b.id
    WHERE COALESCE(p.n, 0) + COALESCE(o.n, 0) > 0
    ORDER BY revenue DESC, b.name
    LIMIT :limit
""")

ORDER_STATUS_SQL = text("""
    SELECT order_status AS status, count(*) AS orders,
           COALESCE(sum(total_amount), 0) AS amount
    FROM public.online_orders
    GROUP BY order_status
    ORDER BY count(*) DESC, order_status
""")

SUBSCRIPTIONS_SQL = text("""
    SELECT COALESCE(plan, 'none') AS plan, COALESCE(status, 'unknown') AS status,
           count(*) AS businesses
    FROM public.subscriptions
    GROUP BY 1, 2
    ORDER BY count(*) DESC, 1, 2
""")


def _rows(session, statement, params=None):
    return [dict(row) for row in session.execute(statement, params or {}).mappings().all()]


def fetch_analytics(session, months=DEFAULT_MONTHS):
    """Run the queries and return the analytics payload."""
    months = parse_months(months)
    totals = session.execute(TOTALS_SQL).mappings().first()
    totals = dict(totals) if totals else {}
    totals["revenue"] = (totals.get("pos_revenue") or 0) + (totals.get("online_revenue") or 0)

    return {
        "months": months,
        "totals": totals,
        "monthly": _rows(session, MONTHLY_SQL, {"months": months}),
        "top_businesses": _rows(session, TOP_BUSINESSES_SQL, {"limit": TOP_LIMIT}),
        "online_orders_by_status": _rows(session, ORDER_STATUS_SQL),
        "subscriptions": _rows(session, SUBSCRIPTIONS_SQL),
    }
