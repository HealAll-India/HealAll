"""Services for consent-based direct messaging."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.core.exceptions import (
    DuplicateException,
    ForbiddenException,
    InvalidStateException,
    NotFoundException,
    RateLimitException,
)
from app.models.case import Case, CaseHelper, CaseHelperStatus
from app.models.message import Conversation, DMConsentRequest, DMConsentStatus, Message
from app.models.post import Post
from app.models.privacy import UserBlock
from app.models.user import User
from app.services import signup_service, text_filter, user_service

DECLINE_COOLDOWN_DAYS = 7
PREVIEW_CHARS = 140
FORMER_MEMBER_NAME = "Former member"


@dataclass(frozen=True)
class ConversationSummary:
    """A conversation as one participant sees it in their list."""

    conversation: Conversation
    other_member_id: UUID
    other_member_name: str
    other_member_avatar_url: str | None
    # None when there are no messages, or when either member has blocked the other.
    last_message: Message | None
    # When the newest message was sent, even if its preview is withheld.
    latest_message_at: datetime | None
    # Either member has blocked the other, so the thread is refused.
    blocked: bool

    @property
    def last_activity(self) -> datetime:
        return self.latest_message_at or self.conversation.created_at


def preview(body: str) -> str:
    """A message body shortened for a list, on a word boundary where possible."""
    text = " ".join(body.split())
    if len(text) <= PREVIEW_CHARS:
        return text
    cut = text[: PREVIEW_CHARS - 1]
    space = cut.rfind(" ")
    return (cut[:space] if space > PREVIEW_CHARS // 2 else cut).rstrip() + "…"


async def _get_user_or_404(db: AsyncSession, user_id: UUID) -> User:
    result = await db.execute(select(User).where(User.id == user_id, User.deleted_at.is_(None)))
    user = result.scalar_one_or_none()
    if not user:
        raise NotFoundException("User not found")
    return user


async def _get_post_or_404(db: AsyncSession, post_id: UUID) -> Post:
    result = await db.execute(select(Post).where(Post.id == post_id, Post.deleted_at.is_(None)))
    post = result.scalar_one_or_none()
    if not post:
        raise NotFoundException("Post not found")
    return post


async def _open_chat(db: AsyncSession, one: UUID, other: UUID, post_id: UUID | None) -> Conversation | None:
    """The chat two members already have about a post, whoever asked for it.

    One is enough, so this also makes anyone else about to start one wait
    until the transaction ends: there is no row yet to lock.
    """
    pair = ":".join(sorted((str(one), str(other))))
    await db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(f"chat:{pair}:{post_id}", 0))))
    return await db.scalar(
        select(Conversation)
        .join(DMConsentRequest, Conversation.consent_id == DMConsentRequest.id)
        .where(
            DMConsentRequest.from_user_id.in_((one, other)),
            DMConsentRequest.to_user_id.in_((one, other)),
            DMConsentRequest.post_id == post_id,
            Conversation.ended_at.is_(None),
        )
        .limit(1)
    )


async def _accepted_to_help(db: AsyncSession, helper_id: UUID, post_id: UUID | None, author_id: UUID) -> bool:
    """Whether the author of this request accepted this member as a helper on it."""
    found = await db.scalar(
        select(CaseHelper.id)
        .join(Case, Case.id == CaseHelper.case_id)
        .join(Post, Post.id == Case.post_id)
        .where(
            Post.id == post_id,
            Post.author_id == author_id,
            CaseHelper.user_id == helper_id,
            CaseHelper.status == CaseHelperStatus.ACTIVE.value,
        )
    )
    return found is not None


async def request_consent(
    db: AsyncSession,
    current_user: User,
    to_user_id: UUID,
    post_id: UUID | None,
) -> DMConsentRequest:
    """Create DM consent request, enforcing block and cooldown rules."""
    if current_user.joined_without_invite and not await _accepted_to_help(db, to_user_id, post_id, current_user.id):
        signup_service.ensure_invited(current_user)
    if current_user.id == to_user_id:
        raise ForbiddenException("Cannot request DM consent from yourself")

    await _get_user_or_404(db, to_user_id)

    if post_id:
        await _get_post_or_404(db, post_id)

    if await user_service.is_user_blocked(db, current_user.id, to_user_id):
        raise ForbiddenException("Blocked users cannot send consent requests")

    # Not DuplicateException (409) here: the iPhone app takes that for "already sent" and tells them to wait.
    if await _open_chat(db, current_user.id, to_user_id, post_id):
        raise ForbiddenException("You can already chat with them in Messages")

    asked_by_them = await db.scalar(
        select(DMConsentRequest.id)
        .where(
            DMConsentRequest.from_user_id == to_user_id,
            DMConsentRequest.to_user_id == current_user.id,
            DMConsentRequest.post_id == post_id,
            DMConsentRequest.status == DMConsentStatus.PENDING.value,
        )
        .limit(1)
    )
    if asked_by_them:
        raise ForbiddenException("They've already asked to chat with you. Answer them in Messages")

    pending_result = await db.execute(
        select(DMConsentRequest).where(
            DMConsentRequest.from_user_id == current_user.id,
            DMConsentRequest.to_user_id == to_user_id,
            DMConsentRequest.post_id == post_id,
            DMConsentRequest.status == DMConsentStatus.PENDING.value,
        )
    )
    pending = pending_result.scalar_one_or_none()
    if pending:
        raise DuplicateException("A consent request is already pending")

    cooldown_threshold = datetime.now(UTC) - timedelta(days=DECLINE_COOLDOWN_DAYS)
    recent_declined_result = await db.execute(
        select(DMConsentRequest).where(
            DMConsentRequest.from_user_id == current_user.id,
            DMConsentRequest.to_user_id == to_user_id,
            DMConsentRequest.post_id == post_id,
            DMConsentRequest.status == DMConsentStatus.DECLINED.value,
            DMConsentRequest.responded_at.is_not(None),
            DMConsentRequest.responded_at >= cooldown_threshold,
        )
    )
    recent_declined = recent_declined_result.scalar_one_or_none()
    if recent_declined:
        raise RateLimitException("Consent was declined recently. Retry after 7 days.")

    consent = DMConsentRequest(
        from_user_id=current_user.id,
        to_user_id=to_user_id,
        post_id=post_id,
        status=DMConsentStatus.PENDING.value,
    )
    db.add(consent)
    await db.flush()
    await db.refresh(consent)

    return consent


async def _get_consent_or_404(db: AsyncSession, request_id: UUID) -> DMConsentRequest:
    result = await db.execute(select(DMConsentRequest).where(DMConsentRequest.id == request_id))
    consent = result.scalar_one_or_none()
    if not consent:
        raise NotFoundException("Consent request not found")
    return consent


async def accept_consent(
    db: AsyncSession,
    request_id: UUID,
    current_user: User,
) -> tuple[DMConsentRequest, Conversation]:
    """Accept a pending consent request and open conversation."""
    consent = await _get_consent_or_404(db, request_id)

    if consent.to_user_id != current_user.id:
        raise ForbiddenException("Only the recipient can accept this request")

    if consent.status != DMConsentStatus.PENDING.value:
        raise InvalidStateException("Only pending requests can be accepted")

    await signup_service.ensure_invited_or_author(db, current_user, consent.post_id)

    if await user_service.is_user_blocked(db, consent.from_user_id, consent.to_user_id):
        raise ForbiddenException("Cannot accept consent due to a block relationship")

    consent.status = DMConsentStatus.ACCEPTED.value
    consent.responded_at = datetime.now(UTC)

    # They may both have asked, back when that was possible.
    conversation = await _open_chat(db, consent.from_user_id, consent.to_user_id, consent.post_id)
    if not conversation:
        conversation = Conversation(
            consent_id=consent.id,
            user_a=consent.from_user_id,
            user_b=consent.to_user_id,
        )
        db.add(conversation)

    await db.flush()
    await db.refresh(consent)
    await db.refresh(conversation)

    return consent, conversation


async def decline_consent(db: AsyncSession, request_id: UUID, current_user: User) -> DMConsentRequest:
    """Decline a pending consent request."""
    consent = await _get_consent_or_404(db, request_id)

    if consent.to_user_id != current_user.id:
        raise ForbiddenException("Only the recipient can decline this request")

    if consent.status != DMConsentStatus.PENDING.value:
        raise InvalidStateException("Only pending requests can be declined")

    consent.status = DMConsentStatus.DECLINED.value
    consent.responded_at = datetime.now(UTC)

    await db.flush()
    await db.refresh(consent)
    return consent


@dataclass(frozen=True)
class IncomingRequest:
    """A pending request to message the current member, with who sent it."""

    consent: DMConsentRequest
    sender: User
    post_title: str | None
    # Whether the sender wrote that post: then they need the help, and aren't offering any.
    sent_by_author: bool


async def list_incoming_requests(db: AsyncSession, current_user: User) -> list[IncomingRequest]:
    """Pending requests to message the current member, newest first.

    Leaves out requests from deleted accounts and from anyone either side has
    blocked, since those can't be accepted. The post title is shown only while
    that post is live and not deleted.
    """
    sender = aliased(User)
    rows = await db.execute(
        select(DMConsentRequest, sender, Post)
        .join(sender, sender.id == DMConsentRequest.from_user_id)
        .outerjoin(Post, Post.id == DMConsentRequest.post_id)
        .where(
            DMConsentRequest.to_user_id == current_user.id,
            DMConsentRequest.status == DMConsentStatus.PENDING.value,
            sender.deleted_at.is_(None),
        )
        .order_by(DMConsentRequest.created_at.desc())
    )
    results = rows.all()
    if not results:
        return []

    sender_ids = {consent.from_user_id for consent, _, _ in results}
    blocks = await db.execute(
        select(UserBlock.blocker_id, UserBlock.blocked_id).where(
            or_(
                and_(UserBlock.blocker_id == current_user.id, UserBlock.blocked_id.in_(sender_ids)),
                and_(UserBlock.blocked_id == current_user.id, UserBlock.blocker_id.in_(sender_ids)),
            )
        )
    )
    blocked = {blocked_id if blocker_id == current_user.id else blocker_id for blocker_id, blocked_id in blocks.all()}

    visible = {"active", "resolved"}
    return [
        IncomingRequest(
            consent=consent,
            sender=user,
            post_title=post.title if post is not None and post.deleted_at is None and post.status in visible else None,
            sent_by_author=post is not None and post.author_id == user.id,
        )
        for consent, user, post in results
        if consent.from_user_id not in blocked
    ]


async def list_conversations(db: AsyncSession, current_user: User) -> list[ConversationSummary]:
    """List the current user's conversations, most recent activity first.

    Each comes with the other participant's name and avatar, and its latest
    message unless either member has blocked the other. A fixed number of
    queries, however many conversations there are.
    """
    result = await db.execute(
        select(Conversation).where(or_(Conversation.user_a == current_user.id, Conversation.user_b == current_user.id))
    )
    conversations = list(result.scalars().all())
    if not conversations:
        return []

    other_ids = {_other_participant_id(c, current_user.id) for c in conversations}
    users = {user.id: user for user in (await db.execute(select(User).where(User.id.in_(other_ids)))).scalars().all()}
    blocks = await db.execute(
        select(UserBlock.blocker_id, UserBlock.blocked_id).where(
            or_(
                and_(UserBlock.blocker_id == current_user.id, UserBlock.blocked_id.in_(other_ids)),
                and_(UserBlock.blocked_id == current_user.id, UserBlock.blocker_id.in_(other_ids)),
            )
        )
    )
    blocked = {blocked_id if blocker_id == current_user.id else blocker_id for blocker_id, blocked_id in blocks.all()}
    # The newest message of each conversation, in one query.
    ranked = (
        select(
            Message,
            func.row_number()
            .over(partition_by=Message.conversation_id, order_by=(Message.created_at.desc(), Message.id.desc()))
            .label("rank"),
        )
        .where(Message.conversation_id.in_([c.id for c in conversations]))
        .subquery()
    )
    newest = aliased(Message, ranked)
    latest = await db.execute(select(newest).where(ranked.c.rank == 1))
    last_by_conversation = {message.conversation_id: message for message in latest.scalars().all()}

    summaries = []
    for conversation in conversations:
        other_id = _other_participant_id(conversation, current_user.id)
        other = users.get(other_id)
        gone = other is None or other.deleted_at is not None
        newest_message = last_by_conversation.get(conversation.id)
        is_blocked = other_id in blocked
        summaries.append(
            ConversationSummary(
                conversation=conversation,
                other_member_id=other_id,
                other_member_name=FORMER_MEMBER_NAME if gone else user_service.shown_name(other, current_user),
                other_member_avatar_url=None if gone else other.avatar_url,
                last_message=None if is_blocked else newest_message,
                latest_message_at=newest_message.created_at if newest_message else None,
                blocked=is_blocked,
            )
        )
    summaries.sort(key=lambda summary: summary.last_activity, reverse=True)
    return summaries


async def _get_conversation_or_404(db: AsyncSession, conversation_id: UUID) -> Conversation:
    result = await db.execute(select(Conversation).where(Conversation.id == conversation_id))
    conversation = result.scalar_one_or_none()
    if not conversation:
        raise NotFoundException("Conversation not found")
    return conversation


def _assert_participant(conversation: Conversation, user_id: UUID) -> None:
    if user_id not in {conversation.user_a, conversation.user_b}:
        raise ForbiddenException("You are not part of this conversation")


def _other_participant_id(conversation: Conversation, current_user_id: UUID) -> UUID:
    if conversation.user_a == current_user_id:
        return conversation.user_b
    return conversation.user_a


async def send_message(
    db: AsyncSession,
    conversation_id: UUID,
    current_user: User,
    body: str,
) -> Message:
    """Send a message in an active conversation."""
    conversation = await _get_conversation_or_404(db, conversation_id)
    _assert_participant(conversation, current_user.id)
    other_user_id = _other_participant_id(conversation, current_user.id)

    if await user_service.is_user_blocked(db, current_user.id, other_user_id):
        raise ForbiddenException("Cannot send message due to a block relationship")

    if conversation.ended_at is not None:
        raise InvalidStateException("Conversation has ended")

    if current_user.joined_without_invite:
        post_id = await db.scalar(
            select(DMConsentRequest.post_id).where(DMConsentRequest.id == conversation.consent_id)
        )
        await signup_service.ensure_invited_or_author(db, current_user, post_id)

    text_filter.check(body)

    message = Message(
        conversation_id=conversation.id,
        sender_id=current_user.id,
        body=body,
    )
    db.add(message)
    await db.flush()
    await db.refresh(message)
    return message


async def get_conversation_with_messages(
    db: AsyncSession,
    conversation_id: UUID,
    current_user: User,
    page: int,
    per_page: int,
) -> tuple[Conversation, User | None, list[Message], bool]:
    """Return the conversation, the other participant and one page of messages.

    Page 1 holds the newest `per_page` messages, later pages older ones; each
    page is in chronological order. The last value says whether an older page
    exists. The other participant is None once their account is deleted.
    """
    conversation = await _get_conversation_or_404(db, conversation_id)
    _assert_participant(conversation, current_user.id)
    other_user_id = _other_participant_id(conversation, current_user.id)

    if await user_service.is_user_blocked(db, current_user.id, other_user_id):
        raise ForbiddenException("Cannot access messages due to a block relationship")

    result = await db.execute(
        select(Message)
        .where(Message.conversation_id == conversation.id)
        .order_by(Message.created_at.desc(), Message.id.desc())
        .offset((page - 1) * per_page)
        .limit(per_page + 1)
    )
    newest_first = list(result.scalars().all())
    has_more = len(newest_first) > per_page
    messages = list(reversed(newest_first[:per_page]))

    other = (
        await db.execute(select(User).where(User.id == other_user_id, User.deleted_at.is_(None)))
    ).scalar_one_or_none()
    return conversation, other, messages, has_more
