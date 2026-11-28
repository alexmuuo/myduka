"""Atomic online order placement function.

Revision ID: 0006_place_online_order
Revises: 0005_storefront_foundation
"""
import os

from alembic import op

revision = "0006_place_online_order"
down_revision = "0005_storefront_foundation"
branch_labels = None
depends_on = None

SQL_FILE = os.path.join(
    os.path.dirname(__file__), "..", "sql", "0006_place_online_order.sql"
)


def upgrade():
    with open(SQL_FILE, encoding="utf-8") as handle:
        op.get_bind().exec_driver_sql(handle.read())


def downgrade():
    op.execute(
        "DROP FUNCTION IF EXISTS public.place_online_order("
        "uuid, uuid, text, text, text, text, text, text, text, text, jsonb)"
    )
