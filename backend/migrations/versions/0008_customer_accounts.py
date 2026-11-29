"""Storefront customer accounts: credentials, default address, order history index.

Revision ID: 0008_customer_accounts
Revises: 0007_online_order_fulfilment
"""
import os

from alembic import op

revision = "0008_customer_accounts"
down_revision = "0007_online_order_fulfilment"
branch_labels = None
depends_on = None

SQL_FILE = os.path.join(
    os.path.dirname(__file__), "..", "sql", "0008_customer_accounts.sql"
)


def upgrade():
    with open(SQL_FILE, encoding="utf-8") as handle:
        op.get_bind().exec_driver_sql(handle.read())


def downgrade():
    raise RuntimeError(
        "Not reversible automatically: dropping customer_credentials would "
        "delete every customer's password."
    )
