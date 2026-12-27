"""Count how many members use HealAll each month.

Revision ID: 016
Revises: 012
Create Date: 2026-12-27

``monthly_active_members`` holds one total per month. ``users.last_active_month``
is only the marker that stops a member being counted twice in a month; it is
overwritten, so there is no month-by-month record of any one person.

Other open branches also follow 012: whichever merges second must point
down_revision at the other.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = "016"
down_revision = "012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("last_active_month", sa.Date(), nullable=True))
    op.create_table(
        "monthly_active_members",
        sa.Column("month", sa.Date(), primary_key=True),
        sa.Column("members", sa.Integer(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("monthly_active_members")
    op.drop_column("users", "last_active_month")
