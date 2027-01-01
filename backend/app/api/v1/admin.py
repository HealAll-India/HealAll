"""Admin-only endpoints."""

import time
from collections import Counter
from dataclasses import asdict
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_any_role
from app.core.after_response import after_response
from app.core.constants import UserRole
from app.db.session import get_db
from app.models.user import User
from app.schemas.admin import (
    AdminStatsResponse,
    MembersListEmailResult,
    MembersListEmailSummary,
    SignupModeRequest,
    SignupModeResponse,
    Under18CloseResponse,
    Under18SummaryResponse,
    Under18WarnResponse,
    UsageAnalyticsResponse,
)
from app.services import admin_service, members_list_email_service, signup_service, under_18_service, usage_service
from app.services.notification_service import SendOutcome

router = APIRouter(prefix="/admin", tags=["admin"])

_ADMIN_ROLES = [UserRole.ADMIN, UserRole.HEAD_ADMIN]
_HEAD_ADMIN = [UserRole.HEAD_ADMIN]


@router.get("/stats", response_model=AdminStatsResponse)
async def get_stats(
    current_user: Annotated[User, Depends(require_any_role(_ADMIN_ROLES))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AdminStatsResponse:
    """Platform-wide metrics for the admin dashboard. Requires ADMIN or HEAD_ADMIN."""
    return await admin_service.get_platform_stats(db)


@router.get("/analytics", response_model=UsageAnalyticsResponse)
async def get_analytics(
    current_user: Annotated[User, Depends(require_any_role(_ADMIN_ROLES))],
    db: Annotated[AsyncSession, Depends(get_db)],
    months: Annotated[int, Query(ge=1, le=36)] = 12,
) -> UsageAnalyticsResponse:
    """Members and usage per month, totals only. Requires ADMIN or HEAD_ADMIN."""
    return await usage_service.get_usage(db, current_user, months)


@router.get("/under-18", response_model=Under18SummaryResponse)
async def get_under_18_summary(
    current_user: Annotated[User, Depends(require_any_role(_HEAD_ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Under18SummaryResponse:
    """How many accounts still say 13 to 17, and where each stands. Requires HEAD_ADMIN."""
    return Under18SummaryResponse(**asdict(await under_18_service.summary(db)))


@router.post("/under-18/warn", response_model=Under18WarnResponse)
async def warn_under_18(
    current_user: Annotated[User, Depends(require_any_role(_HEAD_ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Under18WarnResponse:
    """Email the warning to members on 13 to 17 not yet warned. Requires HEAD_ADMIN."""
    result = await under_18_service.send_warnings(db)
    await db.commit()
    return Under18WarnResponse(**asdict(result))


@router.post("/under-18/close", response_model=Under18CloseResponse)
async def close_under_18(
    background_tasks: BackgroundTasks,
    current_user: Annotated[User, Depends(require_any_role(_HEAD_ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Under18CloseResponse:
    """Delete accounts warned a full week ago that still say 13 to 17. Requires HEAD_ADMIN."""
    result = await under_18_service.close_due(db)
    await db.commit()
    if result.files:
        await after_response(background_tasks, under_18_service.remove_files, result.files)
    return Under18CloseResponse(closed=result.closed)


@router.get("/signup", response_model=SignupModeResponse)
async def get_signup_mode(
    current_user: Annotated[User, Depends(require_any_role(_ADMIN_ROLES))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> SignupModeResponse:
    """Whether people need an invite code to join. Requires ADMIN or HEAD_ADMIN."""
    return SignupModeResponse(**asdict(await signup_service.status(db)))


@router.put("/signup", response_model=SignupModeResponse)
async def set_signup_mode(
    mode: SignupModeRequest,
    current_user: Annotated[User, Depends(require_any_role(_HEAD_ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> SignupModeResponse:
    """Open sign-up to everyone, or make it invite-only again. Requires HEAD_ADMIN."""
    await signup_service.set_invite_required(db, current_user, mode.invite_required)
    await db.commit()
    return SignupModeResponse(**asdict(await signup_service.status(db)))


@router.get("/members-list-email", response_model=MembersListEmailSummary)
async def get_members_list_email(
    current_user: Annotated[User, Depends(require_any_role(_ADMIN_ROLES))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> MembersListEmailSummary:
    """The email about the member list, and how many members get it. Requires ADMIN or HEAD_ADMIN."""
    return MembersListEmailSummary(**asdict(await members_list_email_service.summary(db)))


@router.post("/members-list-email", response_model=MembersListEmailResult)
async def send_members_list_email(
    current_user: Annotated[User, Depends(require_any_role(_ADMIN_ROLES))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> MembersListEmailResult:
    """Send the next batch, one email per member. Requires ADMIN or HEAD_ADMIN."""
    outcomes: Counter[SendOutcome] = Counter()
    stop_at = time.monotonic() + members_list_email_service.BATCH_SECONDS
    for recipient in await members_list_email_service.next_batch(db):
        if time.monotonic() >= stop_at:
            break
        # Committed before the email leaves and again after, so stopping anywhere never sends it twice.
        claimed = await members_list_email_service.claim(db, recipient)
        await db.commit()
        if not claimed:
            continue
        outcome = await members_list_email_service.send(recipient)
        await members_list_email_service.record(db, recipient, outcome)
        await db.commit()
        outcomes[outcome] += 1
        # The provider is down or today's quota is gone: more tries would only add to the unsure ones.
        if outcomes[SendOutcome.REFUSED] + outcomes[SendOutcome.UNKNOWN] >= 3:
            break
    after = await members_list_email_service.summary(db)
    return MembersListEmailResult(
        sent=outcomes[SendOutcome.SENT],
        refused=outcomes[SendOutcome.REFUSED],
        unclear=outcomes[SendOutcome.UNKNOWN],
        to_send=after.to_send,
        left_today=after.left_today,
    )
