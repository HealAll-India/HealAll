"""Case lifecycle endpoints."""

from dataclasses import asdict
from datetime import datetime
from types import EllipsisType
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.after_response import after_response
from app.core.exceptions import DuplicateException
from app.core.limiter import limiter
from app.db.session import get_db
from app.models.case import Case, CaseHelper, CaseHelperStatus
from app.models.post import Post
from app.models.user import User
from app.schemas.case import (
    AddCaseNoteRequest,
    CaseClosureRequestInfo,
    CaseClosureResponse,
    CaseHelperDetail,
    CaseHelperResponse,
    CaseListResponse,
    CaseMember,
    CaseNoteAuthor,
    CaseNoteResponse,
    CaseOwnerInfo,
    CasePostInfo,
    CaseResponse,
    CloseCaseRequest,
    ReopenCaseRequest,
    UpdateCaseRequest,
)
from app.services import case_helper_service, case_service, identity_service, push_service, user_service
from app.services.case_helper_service import ViewerOnCase

router = APIRouter(prefix="/cases", tags=["cases"])


async def _load_user_map(db: AsyncSession, user_ids: list[UUID]) -> dict[UUID, User]:
    if not user_ids:
        return {}

    users_result = await db.execute(select(User).where(User.id.in_(user_ids)))
    return {user.id: user for user in users_result.scalars().all()}


def _to_case_response(
    case,
    post,
    helper_count: int,
    owner: User | None,
    viewer: ViewerOnCase,
    shown_to: User,
) -> CaseResponse:
    owner_info = None
    if owner:
        owner_info = CaseOwnerInfo(
            id=owner.id,
            name=user_service.shown_name(owner, shown_to),
            verification_level=owner.verification_level,
        )

    return CaseResponse(
        id=case.id,
        post=CasePostInfo(
            id=post.id,
            title=post.title,
            category=post.category,
            urgency=post.urgency,
            city=post.city,
            author_id=post.author_id,
        ),
        owner=owner_info,
        status=case.status,
        helper_count=helper_count,
        viewer_is_helper=viewer.helper_status == CaseHelperStatus.ACTIVE.value,
        viewer_has_offered=viewer.helper_status == CaseHelperStatus.PENDING.value,
        ask_again_at=viewer.ask_again_at,
        waiting_count=viewer.waiting,
        closure_requested_by=case.closure_requested_by,
        closure_requested_at=case.closure_requested_at,
        closed_at=case.closed_at,
        created_at=case.created_at,
        updated_at=case.updated_at,
    )


async def _case_response(db: AsyncSession, case: Case, post: Post, helper_count: int, viewer: User) -> CaseResponse:
    """The reply for a single case, with what it takes to look up."""
    owners = await _load_user_map(db, [case.owner_id] if case.owner_id else [])
    response = _to_case_response(
        case=case,
        post=post,
        helper_count=helper_count,
        owner=owners.get(case.owner_id) if case.owner_id else None,
        viewer=(await case_helper_service.viewer_on_cases(db, [(case, post)], viewer))[case.id],
        shown_to=viewer,
    )
    if response.viewer_is_helper:
        response.viewer_needs_id = not await case_service.can_see_exact_location(db, post, viewer)
    return response


@router.get("", response_model=CaseListResponse)
async def list_my_cases(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    page: int = Query(1, ge=1),
    # High, so the website can read its whole list in one answer. The order changes with every activity,
    # so pages read at different times repeat some cases and miss others.
    per_page: int = Query(20, ge=1, le=500),
) -> CaseListResponse:
    """List cases visible to current user."""
    rows, total, helper_counts = await case_service.list_cases_for_user(
        db=db,
        current_user=current_user,
        page=page,
        per_page=per_page,
    )

    owner_ids = [case.owner_id for case, _post in rows if case.owner_id is not None]
    owner_map = await _load_user_map(db, owner_ids)
    viewer_on = await case_helper_service.viewer_on_cases(db, rows, current_user)

    items = [
        _to_case_response(
            case=case,
            post=post,
            helper_count=helper_counts.get(case.id, 0),
            owner=owner_map.get(case.owner_id) if case.owner_id else None,
            viewer=viewer_on[case.id],
            shown_to=current_user,
        )
        for case, post in rows
    ]

    return CaseListResponse(
        items=items,
        page=page,
        per_page=per_page,
        total=total,
        has_next=(page * per_page) < total,
    )


@router.get("/{case_id}", response_model=CaseResponse)
async def get_case(
    case_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CaseResponse:
    """Get case detail by ID."""
    case, post, helper_count = await case_service.get_case_detail(
        db=db,
        case_id=case_id,
        current_user=current_user,
    )

    response = await _case_response(db, case, post, helper_count, current_user)
    if request := await case_service.pending_closure_request(db, case, current_user):
        response.closure_request = CaseClosureRequestInfo(
            remarks=request.remarks, resolution_type=request.resolution_type
        )
    return response


@router.patch("/{case_id}", response_model=CaseResponse)
async def update_case(
    case_id: UUID,
    payload: UpdateCaseRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CaseResponse:
    """Assign or clear case owner (admins, and verifiers who are on the case)."""
    case, post, helper_count = await case_service.update_case_owner(
        db=db,
        case_id=case_id,
        current_user=current_user,
        owner_id=payload.owner_id,
        # As for closing: null means they saw no coordinator, left out means the client didn't say.
        seen_owner_id=payload.seen_owner_id if "seen_owner_id" in payload.model_fields_set else ...,
    )
    # The whole reply before the commit: once it's saved, a failed lookup mustn't say it wasn't.
    response = await _case_response(db, case, post, helper_count, current_user)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise DuplicateException("Resource already exists or constraint violated") from None

    return response


def _to_helper_response(helper: CaseHelper) -> CaseHelperResponse:
    return CaseHelperResponse(
        id=helper.id,
        case_id=helper.case_id,
        user_id=helper.user_id,
        status=helper.status,
        offered_at=helper.offered_at,
        withdrawn_at=helper.withdrawn_at,
    )


@router.get("/{case_id}/helpers", response_model=list[CaseHelperDetail])
async def list_helpers(
    case_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[CaseHelperDetail]:
    """Who wants to help and who is helping (the post's author only)."""
    rows = await case_helper_service.list_helpers(db=db, case_id=case_id, current_user=current_user)
    return [
        CaseHelperDetail(
            member=CaseMember(
                id=user.id,
                name=user_service.shown_name(user, current_user),
                verification_level=user.verification_level,
                id_verified=identity_service.shown_id_verified(user),
            ),
            status=helper.status,
            offered_at=helper.offered_at,
            sees_address=sees_address,
        )
        for helper, user, sees_address in rows
    ]


@router.post(
    "/{case_id}/helpers",
    response_model=CaseHelperResponse,
    status_code=status.HTTP_201_CREATED,
)
@limiter.shared_limit("20/hour", scope="case-offers")  # across cases: a plain limit counts each case's URL apart
async def offer_help(
    request: Request,
    case_id: UUID,
    background_tasks: BackgroundTasks,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CaseHelperResponse:
    """Ask to help on a case. The post's author accepts or declines."""
    try:
        helper = await case_helper_service.offer_help_on_case(
            db=db,
            case_id=case_id,
            current_user=current_user,
        )
        # Before the commit, as in update_case.
        notice = push_service.help_offered(current_user, helper.case_id)
        author_id = await push_service.case_author_id(db, helper.case_id)
        user_ids = await push_service.recipients(db, current_user.id, [author_id])
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise DuplicateException("You have already offered help on this case") from None

    if user_ids:
        await after_response(background_tasks, push_service.notify_users, user_ids, **asdict(notice))

    return _to_helper_response(helper)


@router.post("/{case_id}/helpers/{user_id}/accept", response_model=CaseHelperResponse)
async def accept_helper(
    case_id: UUID,
    user_id: UUID,
    background_tasks: BackgroundTasks,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CaseHelperResponse:
    """Accept an offer to help, which shares the exact address, once their ID is verified while ID checks are on (the post's author only)."""
    helper = await case_helper_service.answer_offer(
        db=db, case_id=case_id, helper_user_id=user_id, current_user=current_user, accept=True
    )
    # Before the commit, as in update_case.
    notice = push_service.help_accepted(current_user, helper.case_id)
    user_ids = await push_service.recipients(db, current_user.id, [helper.user_id])
    await db.commit()

    for helper_id in user_ids:
        await after_response(background_tasks, push_service.notify_user, helper_id, **asdict(notice))

    return _to_helper_response(helper)


@router.post("/{case_id}/helpers/{user_id}/decline", response_model=CaseHelperResponse)
async def decline_helper(
    case_id: UUID,
    user_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CaseHelperResponse:
    """Decline an offer to help (the post's author only). Notifies nobody."""
    helper = await case_helper_service.answer_offer(
        db=db, case_id=case_id, helper_user_id=user_id, current_user=current_user, accept=False
    )
    await db.commit()
    return _to_helper_response(helper)


@router.delete("/{case_id}/helpers/{user_id}", response_model=CaseHelperResponse)
async def withdraw_help(
    case_id: UUID,
    user_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CaseHelperResponse:
    """Take back an offer or leave (self), turn down an offer (the post's author), or take a
    helper off the case (the post's author, the case owner, an admin, or a verifier who is on the case)."""
    helper = await case_helper_service.withdraw_help_from_case(
        db=db,
        case_id=case_id,
        helper_user_id=user_id,
        current_user=current_user,
    )
    await db.commit()
    return _to_helper_response(helper)


@router.post("/{case_id}/notes", response_model=CaseNoteResponse, status_code=status.HTTP_201_CREATED)
@limiter.shared_limit("60/hour", scope="case-notes")
async def add_case_note(
    request: Request,
    case_id: UUID,
    payload: AddCaseNoteRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CaseNoteResponse:
    """Add note to a case (case team only)."""
    note = await case_service.add_case_note(
        db=db,
        case_id=case_id,
        current_user=current_user,
        body=payload.body,
        support_type=payload.support_type,
        hours_contributed=payload.hours_contributed,
        attachment_s3_key=payload.attachment_s3_key,
    )
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise DuplicateException("Resource already exists or constraint violated") from None

    return CaseNoteResponse(
        id=note.id,
        case_id=note.case_id,
        author=CaseNoteAuthor(
            id=current_user.id,
            name=current_user.name,
            verification_level=current_user.verification_level,
        ),
        body=note.body,
        support_type=note.support_type,
        hours_contributed=note.hours_contributed,
        attachment_s3_key=note.attachment_s3_key,
        created_at=note.created_at,
    )


@router.get("/{case_id}/notes", response_model=list[CaseNoteResponse])
async def list_case_notes(
    case_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[CaseNoteResponse]:
    """List case notes (case team only)."""
    notes = await case_service.list_case_notes(
        db=db,
        case_id=case_id,
        current_user=current_user,
    )

    author_map = await _load_user_map(db, [note.author_id for note in notes])

    return [
        CaseNoteResponse(
            id=note.id,
            case_id=note.case_id,
            author=CaseNoteAuthor(
                id=note.author_id,
                name=user_service.shown_name(author_map[note.author_id], current_user),
                verification_level=author_map[note.author_id].verification_level,
            ),
            body=note.body,
            support_type=note.support_type,
            hours_contributed=note.hours_contributed,
            attachment_s3_key=note.attachment_s3_key,
            created_at=note.created_at,
        )
        for note in notes
        if note.author_id in author_map
    ]


def _seen_request(payload: CloseCaseRequest | ReopenCaseRequest | None) -> datetime | None | EllipsisType:
    """The request to close the client says it showed: null means none, left out means it didn't say."""
    if payload is None or "closure_requested_at" not in payload.model_fields_set:
        return ...
    return payload.closure_requested_at


@router.post("/{case_id}/close", response_model=CaseClosureResponse)
async def close_case(
    case_id: UUID,
    payload: CloseCaseRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CaseClosureResponse:
    """Request closure (owner/help-seeker) or confirm it (admins, and verifiers who are on the case)."""
    _case, closure = await case_service.close_case(
        db=db,
        case_id=case_id,
        current_user=current_user,
        resolution_type=payload.resolution_type.value,
        closure_remarks=payload.closure_remarks,
        impact_story=payload.impact_story,
        impact_consent=payload.impact_consent,
        seen_request=_seen_request(payload),
    )
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise DuplicateException("Resource already exists or constraint violated") from None

    return CaseClosureResponse(
        id=closure.id,
        case_id=closure.case_id,
        closed_by=closure.closed_by,
        confirmed_by=closure.confirmed_by,
        resolution_type=closure.resolution_type,
        remarks=closure.remarks,
        impact_story=closure.impact_story,
        impact_consent=closure.impact_consent,
        created_at=closure.created_at,
    )


@router.post("/{case_id}/reopen", response_model=CaseResponse)
async def reopen_case(
    case_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    payload: ReopenCaseRequest | None = None,
) -> CaseResponse:
    """Reopen a case (admins, and verifiers who are on the case)."""
    case = await case_service.reopen_case(
        db=db,
        case_id=case_id,
        current_user=current_user,
        seen_request=_seen_request(payload),
    )

    detail_case, post, helper_count = await case_service.get_case_detail(
        db=db,
        case_id=case.id,
        current_user=current_user,
    )
    # Before the commit, as in update_case.
    response = await _case_response(db, detail_case, post, helper_count, current_user)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise DuplicateException("Resource already exists or constraint violated") from None

    return response
