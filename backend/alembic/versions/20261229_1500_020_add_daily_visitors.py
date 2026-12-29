"""Count different visitors per day.

Revision ID: 020
Revises: 017
Create Date: 2026-12-29

One row of totals per day in India. Nothing about a visitor is stored: each
browser remembers for itself that it was counted. There is no earlier record,
so the totals start on the day this goes live.

Other open branches also follow 017: whichever merges second must point
down_revision at the other.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = "020"
down_revision = "017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "daily_visitors",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("visitors", sa.Integer(), nullable=False),
        sa.Column("new_visitors", sa.Integer(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("daily_visitors")
