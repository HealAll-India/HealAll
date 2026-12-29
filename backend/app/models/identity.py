"""ID checks: what a member proved, never the ID itself."""

from datetime import datetime
from enum import Enum
from uuid import UUID, uuid4

from sqlalchemy import DateTime, ForeignKey, String, func
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class IdType(str, Enum):
    """IDs a member can use. Aadhaar is only ever checked by its signed QR code."""

    AADHAAR = "aadhaar"
    DRIVING_LICENCE = "driving_licence"
    VOTER_ID = "voter_id"
    PASSPORT = "passport"
    PAN = "pan"


class IdentityStatus(str, Enum):
    """Where a check stands."""

    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"


class RejectReason(str, Enum):
    """Fixed reasons, so nobody types details of an ID into the record."""

    NAME_MISMATCH = "name_mismatch"
    UNREADABLE = "unreadable"
    NUMBER_VISIBLE = "number_visible"
    AADHAAR_NOT_ALLOWED = "aadhaar_not_allowed"
    UNDER_18 = "under_18"
    NOT_ACCEPTED = "not_accepted"
    FILE_EXPIRED = "file_expired"


class IdentityCheck(Base):
    """A member's one current check. A new attempt replaces it.

    ``last4`` is set for Aadhaar only. ``object_key`` points at the covered
    picture of another ID and is cleared once a reviewer decides, when the
    file is deleted.
    """

    __tablename__ = "identity_checks"

    id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True, index=True
    )
    id_type: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[str] = mapped_column(String(10), nullable=False, index=True)
    last4: Mapped[str | None] = mapped_column(String(4), nullable=True)
    object_key: Mapped[str | None] = mapped_column(String(200), nullable=True)
    reject_reason: Mapped[str | None] = mapped_column(String(30), nullable=True)
    consent_version: Mapped[str] = mapped_column(String(20), nullable=False)
    consented_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    decided_by: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class IdentityFileOpen(Base):
    """One row each time a reviewer opens a member's ID picture."""

    __tablename__ = "identity_file_opens"

    id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True), primary_key=True, default=uuid4)
    # Not a foreign key: the row outlives a check the member replaces or withdraws.
    check_id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True), nullable=False, index=True)
    member_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    opened_by: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
