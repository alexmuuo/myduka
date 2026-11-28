"""Add business customer profile fields.

Revision ID: 0004_customer_profile_fields
Revises: 0003_business_foundation
"""
import os

from alembic import op

revision = "0004_customer_profile_fields"
down_revision = "0003_business_foundation"
branch_labels = None
depends_on = None

SQL_FILE = os.path.join(
    os.path.dirname(__file__), "..", "sql", "0004_customer_profile_fields.sql"
)


def upgrade():
    with open(SQL_FILE, encoding="utf-8") as handle:
        op.get_bind().exec_driver_sql(handle.read())


def downgrade():
    raise RuntimeError(
        "Not reversible automatically. Removing customer profile fields "
        "would discard business customer data."
    )
