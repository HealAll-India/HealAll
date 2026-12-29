"""Add whatsapp_checks and the WhatsApp columns on users.

Revision ID: 019
Revises: 017
Create Date: 2026-12-29

``users.phone_verified`` stays as it is: it was set on every account without a
check, so it proves nothing. The new columns are filled only by a member who
messaged HealAll from that WhatsApp.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision = "019"
down_revision = "017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "whatsapp_checks",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("code_hash", sa.String(64), nullable=False),
        sa.Column("browser_hash", sa.String(64), nullable=False),
        sa.Column("device", sa.String(60), nullable=False),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column("problem", sa.String(20), nullable=True),
        sa.Column("phone", sa.String(20), nullable=True),
        sa.Column("whatsapp_user_id", sa.String(140), nullable=True),
        sa.Column("sender_key", sa.String(64), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("proven_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )
    op.create_index("ix_whatsapp_checks_code_hash", "whatsapp_checks", ["code_hash"], unique=True)
    op.create_index("ix_whatsapp_checks_browser_hash", "whatsapp_checks", ["browser_hash"], unique=True)
    op.create_index("ix_whatsapp_checks_user_id", "whatsapp_checks", ["user_id"])
    op.create_index("ix_whatsapp_checks_sender_key", "whatsapp_checks", ["sender_key"])

    op.add_column("users", sa.Column("whatsapp_phone", sa.String(20), nullable=True))
    op.add_column("users", sa.Column("whatsapp_user_id", sa.String(140), nullable=True))
    op.add_column("users", sa.Column("whatsapp_linked_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index("ix_users_whatsapp_phone", "users", ["whatsapp_phone"], unique=True)
    op.create_index("ix_users_whatsapp_user_id", "users", ["whatsapp_user_id"], unique=True)


def downgrade() -> None:
    op.drop_index("ix_users_whatsapp_user_id", table_name="users")
    op.drop_index("ix_users_whatsapp_phone", table_name="users")
    op.drop_column("users", "whatsapp_linked_at")
    op.drop_column("users", "whatsapp_user_id")
    op.drop_column("users", "whatsapp_phone")
    op.drop_table("whatsapp_checks")
