"""ID verification: optional for members, reviewed by admins."""

from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_any_role
from app.core.exceptions import NotFoundException
from app.core.limiter import limiter
from app.db.session import get_db
from app.models.identity import IdentityCheck, IdType
from app.models.user import User
from app.schemas.identity import (
    AadhaarQrRequest,
    IdentityCheckInfo,
    IdentityDecisionRequest,
    IdentityQueueItem,
    IdentityQueueResponse,
    IdentityStatusResponse,
    OtherIdRequest,
)
from app.services import identity_service, upload_service


async def require_enabled() -> None:
    """Every route but status and withdrawal is absent while the feature is off."""
    if not identity_service.is_enabled():
        raise NotFoundException("ID verification is not available")


Member = Annotated[User, Depends(get_current_user)]
Reviewer = Annotated[User, Depends(require_any_role(list(identity_service.REVIEWER_ROLES)))]
Database = Annotated[AsyncSession, Depends(get_db)]

router = APIRouter(prefix="/identity", tags=["identity"])
admin_router = APIRouter(prefix="/admin/identity", tags=["admin"], dependencies=[Depends(require_enabled)])


def _info(check: IdentityCheck) -> IdentityCheckInfo:
    return IdentityCheckInfo.model_validate(check, from_attributes=True)


@router.get("", response_model=IdentityStatusResponse)
async def get_status(current_user: Member, db: Database) -> IdentityStatusResponse:
    """Whether the feature is on, and where the caller's own check stands."""
    check = await identity_service.get_check(db, current_user.id)
    return IdentityStatusResponse(
        enabled=identity_service.is_enabled(),
        aadhaar_available=identity_service.aadhaar_available(),
        consent_version=identity_service.CONSENT_VERSION,
        verification_level=current_user.verification_level,
        check=_info(check) if check else None,
    )


@router.post("/aadhaar", response_model=IdentityCheckInfo, dependencies=[Depends(require_enabled)])
@limiter.limit("10/hour")
async def verify_aadhaar(
    request: Request, body: AadhaarQrRequest, current_user: Member, db: Database
) -> IdentityCheckInfo:
    """Check a Secure QR's contents. They are used in memory and never saved."""
    check = await identity_service.verify_aadhaar(db, current_user.id, body.qr_data, body.consent_version)
    await db.commit()
    return _info(check)


@router.post("/other-id", response_model=IdentityCheckInfo, dependencies=[Depends(require_enabled)])
@limiter.limit("10/hour")
async def submit_other_id(
    request: Request, body: OtherIdRequest, current_user: Member, db: Database
) -> IdentityCheckInfo:
    """Send a picture of another ID, its number covered, for an admin to check."""
    check = await identity_service.submit_other_id(
        db, current_user.id, body.id_type, body.image_base64, body.consent_version
    )
    await db.commit()
    return _info(check)


@router.delete("")
async def withdraw(current_user: Member, db: Database) -> dict[str, datetime]:
    """Withdraw consent and delete everything kept about the caller's ID."""
    deleted_at = await identity_service.withdraw(db, current_user.id)
    await db.commit()
    return {"deleted_at": deleted_at}


@admin_router.get("", response_model=IdentityQueueResponse)
async def list_pending(
    current_user: Reviewer, db: Database, limit: Annotated[int, Query(ge=1, le=50)] = 30
) -> IdentityQueueResponse:
    """IDs waiting for review, oldest first."""
    rows, total = await identity_service.pending(db, current_user, limit)
    return IdentityQueueResponse(
        items=[
            IdentityQueueItem(
                check_id=check.id,
                member_id=user.id,
                member_name=user.name,
                id_type=IdType(check.id_type),
                submitted_at=check.consented_at,
            )
            for check, user in rows
        ],
        total=total,
    )


@admin_router.post("/{check_id}/open")
async def open_picture(check_id: UUID, current_user: Reviewer, db: Database) -> Response:
    """The picture itself, once the opening is on record. No link that could be passed on."""
    key = await identity_service.record_open(db, current_user, check_id)
    await db.commit()
    image = await upload_service.get_identity_file(key)
    return Response(
        content=image,
        media_type="image/jpeg",
        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
    )


@admin_router.post("/{check_id}/decision", status_code=status.HTTP_204_NO_CONTENT)
async def decide(check_id: UUID, body: IdentityDecisionRequest, current_user: Reviewer, db: Database) -> None:
    """Approve or reject an ID. Its picture is deleted either way."""
    await identity_service.decide(db, current_user, check_id, body.approve, body.reason)
    await db.commit()
