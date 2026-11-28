"""Storefront foundation: fulfilment branch and stock reservations.

Revision ID: 0005_storefront_foundation
Revises: 0004_customer_profile_fields
"""
import os

from alembic import op

revision = "0005_storefront_foundation"
down_revision = "0004_customer_profile_fields"
branch_labels = None
depends_on = None

SQL_FILE = os.path.join(
    os.path.dirname(__file__), "..", "sql", "0005_storefront_foundation.sql"
)


def upgrade():
    with open(SQL_FILE, encoding="utf-8") as handle:
        op.get_bind().exec_driver_sql(handle.read())


def downgrade():
    raise RuntimeError(
        "Not reversible automatically. Dropping stock_reservations would "
        "discard held online-order stock."
    )
