"""ID verification schemas."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.models.identity import IdentityStatus, IdType, RejectReason
from app.services.aadhaar_qr import MAX_QR_DIGITS

#: 2.5 MB of picture as base64. Lambda refuses request bodies over 6 MB.
MAX_IMAGE_BASE64 = 3_500_000


class IdentityCheckInfo(BaseModel):
    """The member's own current check."""

    id_type: IdType
    status: IdentityStatus
    last4: str | None = None
    reject_reason: RejectReason | None = None
    consented_at: datetime
    decided_at: datetime | None = None


class IdentityStatusResponse(BaseModel):
    """What the ID page needs to draw itself."""

    enabled: bool
    aadhaar_available: bool
    consent_version: str
    verification_level: int
    check: IdentityCheckInfo | None = None


class _Consented(BaseModel):
    """Every submission carries the consent wording the member agreed to."""

    consent: Literal[True]
    consent_version: str = Field(..., max_length=20)


class AadhaarQrRequest(_Consented):
    """The digits read from the Secure QR on the member's own device."""

    qr_data: str = Field(..., max_length=MAX_QR_DIGITS)


class OtherIdRequest(_Consented):
    """A picture of another ID with its number already covered."""

    id_type: Literal["driving_licence", "voter_id", "passport", "pan"]
    number_covered: Literal[True]
    image_base64: str = Field(..., max_length=MAX_IMAGE_BASE64)


class IdentityQueueItem(BaseModel):
    """One ID waiting for a reviewer. The picture is fetched separately."""

    check_id: UUID
    member_id: UUID
    member_name: str
    id_type: IdType
    submitted_at: datetime


class IdentityQueueResponse(BaseModel):
    """IDs waiting, oldest first."""

    items: list[IdentityQueueItem]
    total: int


class IdentityDecisionRequest(BaseModel):
    """Approve, or reject with one of the fixed reasons."""

    approve: bool
    reason: RejectReason | None = None
