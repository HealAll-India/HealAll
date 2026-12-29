"""Add identity_checks and identity_file_opens for ID verification.

Revision ID: 021
Revises: 017
Create Date: 2026-12-29
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision = "021"
down_revision = "017"
branch_labels = None
depends_on = None


def _user_fk(name: str, ondelete: str, *, nullable: bool) -> sa.Column:
    return sa.Column(
        name, postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete=ondelete), nullable=nullable
    )


def upgrade() -> None:
    op.create_table(
        "identity_checks",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        _user_fk("user_id", "CASCADE", nullable=False),
        sa.Column("id_type", sa.String(length=20), nullable=False),
        sa.Column("status", sa.String(length=10), nullable=False),
        sa.Column("last4", sa.String(length=4), nullable=True),
        sa.Column("object_key", sa.String(length=200), nullable=True),
        sa.Column("reject_reason", sa.String(length=30), nullable=True),
        sa.Column("consent_version", sa.String(length=20), nullable=False),
        sa.Column("consented_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        _user_fk("decided_by", "SET NULL", nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_identity_checks_user_id", "identity_checks", ["user_id"], unique=True)
    op.create_index("ix_identity_checks_status", "identity_checks", ["status"])
    op.create_table(
        "identity_file_opens",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("check_id", postgresql.UUID(as_uuid=True), nullable=False),
        _user_fk("member_id", "CASCADE", nullable=False),
        _user_fk("opened_by", "SET NULL", nullable=True),
        sa.Column("opened_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )
    op.create_index("ix_identity_file_opens_check_id", "identity_file_opens", ["check_id"])
    op.create_index("ix_identity_file_opens_member_id", "identity_file_opens", ["member_id"])


def downgrade() -> None:
    op.drop_table("identity_file_opens")
    op.drop_table("identity_checks")
