"""Record of when sign-up was opened or put back to invite-only."""

from uuid import UUID, uuid4

from sqlalchemy import Boolean, ForeignKey
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class SignupModeChange(Base, TimestampMixin):
    """One row per change. The newest says how sign-up works now; none means invite-only."""

    __tablename__ = "signup_mode_changes"

    id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True), primary_key=True, default=uuid4)
    invite_required: Mapped[bool] = mapped_column(Boolean, nullable=False)
    changed_by: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
