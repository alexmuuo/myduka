"""Online order fulfilment: confirm, advance, cancel, record payment.

Revision ID: 0007_online_order_fulfilment
Revises: 0006_place_online_order
"""
import os

from alembic import op

revision = "0007_online_order_fulfilment"
down_revision = "0006_place_online_order"
branch_labels = None
depends_on = None

SQL_FILE = os.path.join(
    os.path.dirname(__file__), "..", "sql", "0007_online_order_fulfilment.sql"
)


def upgrade():
    with open(SQL_FILE, encoding="utf-8") as handle:
        op.get_bind().exec_driver_sql(handle.read())


def downgrade():
    raise RuntimeError(
        "Not reversible automatically: the allocation table records which "
        "batches confirmed orders took stock from."
    )
