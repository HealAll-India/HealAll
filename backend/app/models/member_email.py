"""Emails sent to every member, such as news of a privacy policy change."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, String
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class MemberEmail(Base):
    """One of those emails and one member, so nobody gets the same one twice.

    Saved before the email is handed over. While ``sent_at`` is empty we don't
    know whether it went out.
    """

    __tablename__ = "member_emails"

    user_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    kind: Mapped[str] = mapped_column(String(40), primary_key=True)
    first_tried_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_tried_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
