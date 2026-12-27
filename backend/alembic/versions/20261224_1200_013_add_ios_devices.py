"""Add ios_devices for iPhone push notifications.

Revision ID: 013
Revises: 012
Create Date: 2026-12-24

One row per iPhone that turned notifications on in the HealAll app. The token
is unique (a shared phone moves to whoever turned them on last) and rows are
deleted with the account.
"""

from __future__ import annotations

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

# revision identifiers, used by Alembic.
revision = "013"
down_revision = "012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "ios_devices",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("token", sa.String(length=200), nullable=False),
        sa.Column("environment", sa.String(length=10), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("last_success_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("token", name="uq_ios_devices_token"),
    )
    op.create_index("ix_ios_devices_user_id", "ios_devices", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_ios_devices_user_id", table_name="ios_devices")
    op.drop_table("ios_devices")
