"""Phase 2 business foundation: profile fields, branch managers, invitations.

Applies sql/0003_business_foundation.sql (additive and idempotent: new
columns/tables/indexes only; the existing business_invitations table is
extended, never replaced). Take a database backup before running on
production.

Revision ID: 0003_business_foundation
Revises: 0002_batch_inventory
"""
import os

from alembic import op

revision = "0003_business_foundation"
down_revision = "0002_batch_inventory"
branch_labels = None
depends_on = None

SQL_FILE = os.path.join(
    os.path.dirname(__file__), "..", "sql", "0003_business_foundation.sql"
)


def upgrade():
    with open(SQL_FILE, encoding="utf-8") as handle:
        sql = handle.read()

    op.get_bind().exec_driver_sql(sql)


def downgrade():
    raise RuntimeError(
        "Not reversible automatically. The manual rollback statements are "
        "commented at the bottom of sql/0003_business_foundation.sql."
    )
