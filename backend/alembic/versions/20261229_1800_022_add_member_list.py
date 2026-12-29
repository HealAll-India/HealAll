"""Add the member list: each member's choice, their own tag, and an index to read it by name.

``show_in_members`` stays NULL until a member chooses, so everyone's default is
one constant in ``member_list_service`` and no row needs filling in here.

Revision ID: 022
Revises: 021
Create Date: 2026-12-29
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = "022"
down_revision = "021"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("user_privacy_settings", sa.Column("show_in_members", sa.Boolean(), nullable=True))
    op.add_column("users", sa.Column("member_tag", sa.String(length=30), nullable=True))
    op.create_index(
        "ix_users_member_list",
        "users",
        [sa.text("lower(name)"), "id"],
        postgresql_where=sa.text("is_active AND deleted_at IS NULL"),
    )


def downgrade() -> None:
    op.drop_index("ix_users_member_list", table_name="users")
    op.drop_column("users", "member_tag")
    op.drop_column("user_privacy_settings", "show_in_members")
