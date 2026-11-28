"""Business-scoped, batch-cost-aware reporting endpoints for MyDuka."""
import uuid
from datetime import date, datetime
from decimal import Decimal

from flask import Blueprint, g, jsonify, request
from sqlalchemy import text

from auth import accessible_branch_ids, business_permission_required
from extensions import db

report_bp = Blueprint("report_bp", __name__)


def _json_safe(value):
    if isinstance(value, dict):
        return {key: _json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_safe(item) for item in value]
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    return value


def _error(message, status=400):
    return jsonify({"status": "error", "message": message}), status


def _check_business(business_id):
    if str(business_id) != str(g.business_id):
        return _error("Business access denied.", 403)
    return None


def _filters(alias, business_id, branch_id, scope, date_column=None,
             date_from=None, date_to=None):
    clauses = [f"{alias}.business_id = :business_id"]
    params = {"business_id": business_id}

    if branch_id:
        clauses.append(f"{alias}.branch_id = :branch_id")
        params["branch_id"] = branch_id
    elif scope is not None:
        clauses.append(f"{alias}.branch_id = ANY(CAST(:branch_ids AS uuid[]))")
        params["branch_ids"] = list(scope)

    if date_column and date_from:
        clauses.append(f"{alias}.{date_column} >= :date_from")
        params["date_from"] = date_from
    if date_column and date_to:
        clauses.append(f"{alias}.{date_column} < :date_to")
        params["date_to"] = date_to

    return " AND ".join(clauses), params


@report_bp.route(
    "/api/businesses/<uuid:business_id>/reports/overview",
    methods=["GET"]
)
@business_permission_required("reports.view")
def get_business_report_overview(business_id):
    denied = _check_business(business_id)
    if denied:
        return denied

    branch_id = None
    raw_branch_id = request.args.get("branch_id")
    if raw_branch_id and raw_branch_id != "all":
        try:
            branch_id = uuid.UUID(str(raw_branch_id))
        except (ValueError, TypeError):
            return _error("A valid branch_id is required.")
        scope = accessible_branch_ids()
        if scope is not None and branch_id not in scope:
            return _error("You do not have access to this branch.", 403)
    else:
        scope = accessible_branch_ids()

    date_from = request.args.get("date_from")
    date_to = request.args.get("date_to")

    pos_where, pos_params = _filters(
        "s", business_id, branch_id, scope, "sold_at", date_from, date_to
    )
    order_where, order_params = _filters(
        "o", business_id, branch_id, scope, "placed_at", date_from, date_to
    )
    inventory_where, inventory_params = _filters(
        "st", business_id, branch_id, scope
    )

    pos_summary = db.session.execute(
        text(f"""
            SELECT
                COUNT(*) AS sales_count,
                COALESCE(SUM(s.total_amount), 0) AS revenue,
                COALESCE(SUM(s.amount_paid), 0) AS collected,
                COALESCE(SUM(GREATEST(s.total_amount - s.amount_paid, 0)), 0)
                    AS outstanding
            FROM public.pos_sales s
            WHERE {pos_where} AND s.status = 'completed'
        """),
        pos_params,
    ).mappings().first()

    online_summary = db.session.execute(
        text(f"""
            SELECT
                COUNT(*) AS order_count,
                COALESCE(SUM(o.total_amount), 0) AS revenue,
                COALESCE(SUM(o.amount_paid), 0) AS collected,
                COALESCE(SUM(GREATEST(o.total_amount - o.amount_paid, 0)), 0)
                    AS outstanding
            FROM public.online_orders o
            WHERE {order_where} AND o.order_status <> 'cancelled'
        """),
        order_params,
    ).mappings().first()

    pos_cost = db.session.execute(
        text(f"""
            SELECT COALESCE(
                SUM(
                    COALESCE(
                        NULLIF(allocation_cost.cost_total, 0),
                        i.buying_price * i.quantity,
                        0
                    )
                ),
                0
            ) AS total_cost
            FROM public.pos_sale_items i
            JOIN public.pos_sales s
              ON s.id = i.sale_id AND s.business_id = i.business_id
            LEFT JOIN LATERAL (
                SELECT SUM(a.quantity * a.unit_cost) AS cost_total
                FROM public.sale_item_batch_allocations a
                WHERE a.business_id = i.business_id
                  AND a.sale_item_id = i.id
                  AND a.reversed_at IS NULL
            ) allocation_cost ON TRUE
            WHERE {pos_where} AND s.status = 'completed'
        """),
        pos_params,
    ).mappings().first()["total_cost"]

    inventory_rows = db.session.execute(
        text(f"""
            SELECT
                st.product_id,
                p.name AS product_name,
                COALESCE(c.name, 'Uncategorised') AS category,
                st.branch_id,
                b.name AS branch_name,
                st.quantity,
                st.reorder_level,
                COALESCE(
                    SUM(sb.quantity_remaining * sb.buying_price)
                    FILTER (WHERE sb.quantity_remaining > 0),
                    0
                ) AS inventory_value,
                st.updated_at,
                (st.reorder_level > 0 AND st.quantity <= st.reorder_level)
                    AS is_low_stock
            FROM public.branch_product_stock st
            JOIN public.products p
              ON p.id = st.product_id AND p.business_id = st.business_id
            JOIN public.branches b
              ON b.id = st.branch_id AND b.business_id = st.business_id
            LEFT JOIN public.categories c
              ON c.id = p.category_id AND c.business_id = p.business_id
            LEFT JOIN public.stock_batches sb
              ON sb.business_id = st.business_id
             AND sb.branch_id = st.branch_id
             AND sb.product_id = st.product_id
            WHERE {inventory_where} AND p.is_active IS TRUE
            GROUP BY st.product_id, p.name, c.name, st.branch_id,
                     b.name, st.quantity, st.reorder_level, st.updated_at
            ORDER BY p.name, b.name
        """),
        inventory_params,
    ).mappings().all()
    inventory = [dict(row) for row in inventory_rows]

    inventory_units = sum(Decimal(str(row["quantity"] or 0)) for row in inventory)
    inventory_value = sum(Decimal(str(row["inventory_value"] or 0)) for row in inventory)
    low_stock_count = sum(1 for row in inventory if row["is_low_stock"])
    total_products = len({str(row["product_id"]) for row in inventory})

    trend_pos = db.session.execute(
        text(f"""
            SELECT
                DATE(s.sold_at) AS report_date,
                COUNT(*) AS transaction_count,
                COALESCE(SUM(s.total_amount), 0) AS revenue
            FROM public.pos_sales s
            WHERE {pos_where} AND s.status = 'completed'
            GROUP BY DATE(s.sold_at)
            ORDER BY DATE(s.sold_at)
        """),
        pos_params,
    ).mappings().all()

    trend_online = db.session.execute(
        text(f"""
            SELECT
                DATE(o.placed_at) AS report_date,
                COUNT(*) AS transaction_count,
                COALESCE(SUM(o.total_amount), 0) AS revenue
            FROM public.online_orders o
            WHERE {order_where} AND o.order_status <> 'cancelled'
            GROUP BY DATE(o.placed_at)
            ORDER BY DATE(o.placed_at)
        """),
        order_params,
    ).mappings().all()

    trend = {}
    for row in trend_pos:
        key = row["report_date"].isoformat()
        trend[key] = {
            "date": key, "pos_revenue": row["revenue"], "pos_count": int(row["transaction_count"]),
            "online_revenue": Decimal("0"), "online_count": 0,
        }
    for row in trend_online:
        key = row["report_date"].isoformat()
        trend.setdefault(key, {
            "date": key, "pos_revenue": Decimal("0"), "pos_count": 0,
            "online_revenue": Decimal("0"), "online_count": 0,
        })
        trend[key]["online_revenue"] = row["revenue"]
        trend[key]["online_count"] = int(row["transaction_count"])

    sales = []
    for key in sorted(trend):
        row = trend[key]
        row["total_revenue"] = Decimal(str(row["pos_revenue"])) + Decimal(str(row["online_revenue"]))
        row["transaction_count"] = row["pos_count"] + row["online_count"]
        sales.append(row)

    payment_rows = db.session.execute(
        text(f"""
            SELECT payment_method,
                   COALESCE(SUM(amount), 0) AS amount,
                   COUNT(*) AS transaction_count
            FROM (
                SELECT pp.payment_method, pp.amount
                FROM public.pos_sale_payments pp
                JOIN public.pos_sales s
                  ON s.id = pp.sale_id AND s.business_id = pp.business_id
                WHERE {pos_where} AND s.status = 'completed'

                UNION ALL

                SELECT op.payment_method, op.amount
                FROM public.online_order_payments op
                JOIN public.online_orders o
                  ON o.id = op.order_id AND o.business_id = op.business_id
                WHERE {order_where}
                  AND o.order_status <> 'cancelled'
                  AND op.payment_status = 'paid'
            ) payment_records
            GROUP BY payment_method
            ORDER BY amount DESC
        """),
        {**pos_params, **order_params},
    ).mappings().all()
    payments = [dict(row) for row in payment_rows]

    sales_by_channel = [
        {
            "channel": "POS",
            "revenue": pos_summary["revenue"],
            "transactions": int(pos_summary["sales_count"]),
        },
        {
            "channel": "Online",
            "revenue": online_summary["revenue"],
            "transactions": int(online_summary["order_count"]),
        },
    ]

    pos_sales_rows = db.session.execute(
        text(f"""
            SELECT
                s.id, s.sale_number AS reference, s.sale_number,
                s.sold_at AS date, s.total_amount AS amount,
                s.status, s.branch_id, b.name AS branch_name,
                p.full_name AS cashier_name,
                COUNT(i.id) AS item_count
            FROM public.pos_sales s
            JOIN public.branches b
              ON b.id = s.branch_id AND b.business_id = s.business_id
            LEFT JOIN public.profiles p ON p.id = s.cashier_id
            LEFT JOIN public.pos_sale_items i
              ON i.sale_id = s.id AND i.business_id = s.business_id
            WHERE {pos_where}
            GROUP BY s.id, b.name, p.full_name
            ORDER BY s.sold_at DESC
            LIMIT 500
        """),
        pos_params,
    ).mappings().all()
    pos_sales = [dict(row) for row in pos_sales_rows]

    order_rows = db.session.execute(
        text(f"""
            SELECT
                o.id, o.order_number AS reference, o.order_number,
                o.placed_at AS date, o.total_amount AS amount,
                o.order_status AS status, o.payment_status,
                o.customer_name, o.customer_phone,
                o.branch_id, b.name AS branch_name,
                COALESCE(item_counts.item_count, 0) AS item_count
            FROM public.online_orders o
            JOIN public.branches b
              ON b.id = o.branch_id AND b.business_id = o.business_id
            LEFT JOIN LATERAL (
                SELECT COUNT(*) AS item_count
                FROM public.online_order_items oi
                WHERE oi.business_id = o.business_id
                  AND oi.order_id = o.id
            ) item_counts ON TRUE
            WHERE {order_where}
            ORDER BY o.placed_at DESC
            LIMIT 500
        """),
        order_params,
    ).mappings().all()
    orders = [dict(row) for row in order_rows]

    top_products_rows = db.session.execute(
        text(f"""
            SELECT product_id, product_name,
                   SUM(quantity) AS quantity,
                   SUM(revenue) AS revenue,
                   SUM(cost) AS cost
            FROM (
                SELECT
                    i.product_id,
                    i.product_name,
                    i.quantity,
                    i.line_total AS revenue,
                    COALESCE(
                        NULLIF(allocation_cost.cost_total, 0),
                        i.buying_price * i.quantity,
                        0
                    ) AS cost
                FROM public.pos_sale_items i
                JOIN public.pos_sales s
                  ON s.id = i.sale_id AND s.business_id = i.business_id
                LEFT JOIN LATERAL (
                    SELECT SUM(a.quantity * a.unit_cost) AS cost_total
                    FROM public.sale_item_batch_allocations a
                    WHERE a.business_id = i.business_id
                      AND a.sale_item_id = i.id
                      AND a.reversed_at IS NULL
                ) allocation_cost ON TRUE
                WHERE {pos_where} AND s.status = 'completed'

                UNION ALL

                SELECT
                    oi.product_id,
                    oi.product_name,
                    oi.quantity,
                    oi.line_total AS revenue,
                    COALESCE(oi.buying_price * oi.quantity, 0) AS cost
                FROM public.online_order_items oi
                JOIN public.online_orders o
                  ON o.id = oi.order_id AND o.business_id = oi.business_id
                WHERE {order_where} AND o.order_status <> 'cancelled'
            ) product_sales
            GROUP BY product_id, product_name
            ORDER BY SUM(revenue) DESC
            LIMIT 10
        """),
        {**pos_params, **order_params},
    ).mappings().all()
    top_products = [dict(row) for row in top_products_rows]

    branch_performance_rows = db.session.execute(
        text(f"""
            SELECT branch_id, branch_name,
                   SUM(revenue) AS revenue,
                   SUM(transaction_count) AS transaction_count
            FROM (
                SELECT
                    s.branch_id, b.name AS branch_name,
                    SUM(s.total_amount) AS revenue,
                    COUNT(*) AS transaction_count
                FROM public.pos_sales s
                JOIN public.branches b
                  ON b.id = s.branch_id AND b.business_id = s.business_id
                WHERE {pos_where} AND s.status = 'completed'
                GROUP BY s.branch_id, b.name

                UNION ALL

                SELECT
                    o.branch_id, b.name AS branch_name,
                    SUM(o.total_amount) AS revenue,
                    COUNT(*) AS transaction_count
                FROM public.online_orders o
                JOIN public.branches b
                  ON b.id = o.branch_id AND b.business_id = o.business_id
                WHERE {order_where} AND o.order_status <> 'cancelled'
                GROUP BY o.branch_id, b.name
            ) branch_sales
            GROUP BY branch_id, branch_name
            ORDER BY SUM(revenue) DESC
        """),
        {**pos_params, **order_params},
    ).mappings().all()
    branch_performance = [dict(row) for row in branch_performance_rows]

    category_totals = {}
    for row in inventory:
        category = row["category"] or "Uncategorised"
        category_totals.setdefault(category, {
            "category": category,
            "quantity": Decimal("0"),
            "inventory_value": Decimal("0"),
        })
        category_totals[category]["quantity"] += Decimal(str(row["quantity"] or 0))
        category_totals[category]["inventory_value"] += Decimal(str(row["inventory_value"] or 0))
    inventory_by_category = list(category_totals.values())

    branches_query = """
        SELECT id, name
        FROM public.branches
        WHERE business_id = :business_id AND is_active IS TRUE
    """
    branch_params = {"business_id": business_id}
    if branch_id:
        branches_query += " AND id = :branch_id"
        branch_params["branch_id"] = branch_id
    elif scope is not None:
        branches_query += " AND id = ANY(CAST(:branch_ids AS uuid[]))"
        branch_params["branch_ids"] = list(scope)
    branches_query += " ORDER BY name"
    branches = [
        {"id": str(row["id"]), "name": row["name"]}
        for row in db.session.execute(text(branches_query), branch_params).mappings().all()
    ]

    pos_revenue = Decimal(str(pos_summary["revenue"] or 0))
    online_revenue = Decimal(str(online_summary["revenue"] or 0))
    collected = Decimal(str(pos_summary["collected"] or 0)) + Decimal(str(online_summary["collected"] or 0))
    outstanding = Decimal(str(pos_summary["outstanding"] or 0)) + Decimal(str(online_summary["outstanding"] or 0))
    cost = Decimal(str(pos_cost or 0))

    summary = {
        "pos_revenue": pos_revenue,
        "online_revenue": online_revenue,
        "total_revenue": pos_revenue + online_revenue,
        "total_collected": collected,
        "outstanding_balance": outstanding,
        "pos_cost": cost,
        "pos_gross_profit": pos_revenue - cost,
        "sales_count": int(pos_summary["sales_count"]),
        "online_order_count": int(online_summary["order_count"]),
        "total_transactions": int(pos_summary["sales_count"]) + int(online_summary["order_count"]),
        "inventory_units": inventory_units,
        "inventory_value": inventory_value,
        "total_products": total_products,
        "low_stock_count": low_stock_count,
    }

    return jsonify(_json_safe({
        "status": "success",
        "summary": summary,
        "sales": sales,
        "posSales": pos_sales,
        "orders": orders,
        "inventory": inventory,
        "payments": payments,
        "salesByChannel": sales_by_channel,
        "topProducts": top_products,
        "branchPerformance": branch_performance,
        "inventoryByCategory": inventory_by_category,
        "branches": branches,
    })), 200
