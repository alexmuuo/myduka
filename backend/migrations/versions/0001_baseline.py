"""Baseline: schema as captured from the live Supabase project (2026-11-27).

New Supabase project:      flask db upgrade
EXISTING Supabase project: flask db stamp 0001_baseline   (do NOT run the SQL)

Revision ID: 0001_baseline
Revises:
"""
import os

from alembic import op

revision = "0001_baseline"
down_revision = None
branch_labels = None
depends_on = None

SQL_FILE = os.path.join(
    os.path.dirname(__file__), "..", "sql", "0001_baseline_schema.sql"
)


def upgrade():
    with open(SQL_FILE, encoding="utf-8") as handle:
        sql = handle.read()

    # exec_driver_sql sends the script as-is (no bind-parameter parsing).
    op.get_bind().exec_driver_sql(sql)


def downgrade():
    raise RuntimeError(
        "The baseline migration is intentionally not reversible. "
        "Dropping the schema would destroy business data."
    )
