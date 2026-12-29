"""Add case_helpers.needs_id: accepted while ID checks were on, so the exact address waits for a verified ID.

Everyone already on a case keeps what they see: the column starts out false.

Revision ID: 024
Revises: 023
Create Date: 2026-12-30
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = "024"
down_revision = "023"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("case_helpers", sa.Column("needs_id", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    op.drop_column("case_helpers", "needs_id")
