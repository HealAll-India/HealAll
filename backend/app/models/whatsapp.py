"""One try at proving a WhatsApp account by messaging HealAll."""

from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import DateTime, ForeignKey, String
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class WhatsAppCheck(Base, TimestampMixin):
    """A one-time code a browser asked for, and who sent it back by WhatsApp.

    Holds no message text and neither secret, only their hashes. The sender's
    number and id are cleared once the check is used, and whole rows go after
    an hour (see whatsapp_service.delete_old_checks).
    """

    __tablename__ = "whatsapp_checks"

    id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True), primary_key=True, default=uuid4)
    # SHA-256 of the code in the message, and of the secret in the browser's cookie.
    code_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    browser_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    # "Chrome on Android", as written in the message.
    device: Mapped[str] = mapped_column(String(60), nullable=False)
    # Set when a signed-in member asked, to link WhatsApp to that account only.
    user_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True
    )
    # Why the last message with this code was refused, for the waiting page.
    problem: Mapped[str | None] = mapped_column(String(20), nullable=True)
    # The sender, as Meta reported it. The number is missing for people who hide it.
    phone: Mapped[str | None] = mapped_column(String(20), nullable=True)
    whatsapp_user_id: Mapped[str | None] = mapped_column(String(140), nullable=True)
    # Keyed hash of the sender, kept until the row goes, to limit tries per number.
    sender_key: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    proven_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
