"""Add posts.society, posts.society_key and posts.on_behalf_of.

Revision ID: 018
Revises: 012
Create Date: 2026-12-27

All three are optional and empty on existing posts. Other open changes hold
013 to 017: whichever merges later points ``down_revision`` at the one before.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = "018"
down_revision = "017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("posts", sa.Column("society", sa.String(80), nullable=True))
    op.add_column("posts", sa.Column("society_key", sa.String(80), nullable=True))
    op.add_column("posts", sa.Column("on_behalf_of", sa.String(20), nullable=True))
    op.create_index("ix_posts_city_society_key", "posts", ["city", "society_key"])


def downgrade() -> None:
    op.drop_index("ix_posts_city_society_key", table_name="posts")
    op.drop_column("posts", "on_behalf_of")
    op.drop_column("posts", "society_key")
    op.drop_column("posts", "society")
