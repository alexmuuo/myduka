"""Batch-based inventory: receipts, batches, allocations, transfers, functions.

Applies sql/0002_batch_inventory.sql (additive; creates new objects only).
Take a database backup before running on production.

Revision ID: 0002_batch_inventory
Revises: 0001_baseline
"""
import os

from alembic import op

revision = "0002_batch_inventory"
down_revision = "0001_baseline"
branch_labels = None
depends_on = None

SQL_FILE = os.path.join(
    os.path.dirname(__file__), "..", "sql", "0002_batch_inventory.sql"
)


def upgrade():
    with open(SQL_FILE, encoding="utf-8") as handle:
        sql = handle.read()

    op.get_bind().exec_driver_sql(sql)


def downgrade():
    raise RuntimeError(
        "Not reversible automatically: dropping batch tables would destroy "
        "stock history. If the tables are empty and you really need to roll "
        "back, run sql/manual/0002_rollback.sql by hand."
    )
