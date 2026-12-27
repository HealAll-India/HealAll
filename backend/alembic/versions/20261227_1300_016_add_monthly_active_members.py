"""Count active members per month, and code emails per day.

Revision ID: 016
Revises: 012
Create Date: 2026-12-27

``monthly_active_members`` holds one total per month. ``users.last_active_month``
is only the marker that stops a member being counted twice in a month; it is
overwritten, so there is no month-by-month record of any one person.

``daily_code_emails`` holds how many sign-in code emails went out each UTC day,
so the count outlives the codes themselves. It starts from the codes still stored.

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
    op.create_table(
        "daily_code_emails",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("sent", sa.Integer(), nullable=False),
    )
    op.execute("""
        INSERT INTO daily_code_emails (day, sent)
        SELECT CAST(created_at AT TIME ZONE 'UTC' AS DATE), count(*)
        FROM otp_attempts
        WHERE position('@' in phone_or_email) > 0
        GROUP BY 1
    """)


def downgrade() -> None:
    op.drop_table("daily_code_emails")
    op.drop_table("monthly_active_members")
    op.drop_column("users", "last_active_month")
