"""Post (help request) models."""

from enum import Enum
from uuid import UUID, uuid4

from sqlalchemy import ColumnElement, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint, case, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, SoftDeleteMixin, TimestampMixin


class PostStatus(str, Enum):
    """Post status."""

    DRAFT = "draft"
    SUBMITTED = "submitted"
    NEEDS_INFO = "needs_info"
    VERIFIED = "verified"
    REJECTED = "rejected"
    ACTIVE = "active"
    RESOLVED = "resolved"


class PostCategory(str, Enum):
    """Post categories."""

    EMOTIONAL_SUPPORT = "emotional_support"
    MENTORSHIP = "mentorship"
    SKILL_SHARING = "skill_sharing"
    NAVIGATION = "navigation"
    ON_GROUND = "on_ground"
    URGENT = "urgent"


class PostUrgency(str, Enum):
    """Post urgency levels."""

    LOW = "low"
    NORMAL = "normal"
    HIGH = "high"
    CRITICAL = "critical"


class OnBehalfOf(str, Enum):
    """Who a request is for, when it isn't for its author."""

    FAMILY = "family"
    FRIEND = "friend"
    CHILD = "child"
    OTHER = "other"


class Post(Base, TimestampMixin, SoftDeleteMixin):
    """Help request post."""

    __tablename__ = "posts"

    id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True), primary_key=True, default=uuid4)
    author_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    urgency: Mapped[str] = mapped_column(String(10), nullable=False, default="normal", index=True)
    city: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    # Nearest landmark / street address — required on new posts (enforced in API
    # schema), nullable on the column so legacy posts don't fail to migrate.
    address: Mapped[str | None] = mapped_column(String(300), nullable=True)
    pincode: Mapped[str | None] = mapped_column(String(10), nullable=True, index=True)
    # Optional housing society: the name as typed, and the key that groups its
    # spellings (services/society.py). Shown to signed-in members only.
    society: Mapped[str | None] = mapped_column(String(80), nullable=True)
    society_key: Mapped[str | None] = mapped_column(String(80), nullable=True)
    # Optional map pin coordinates
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="draft", index=True)
    contact_prefs: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    # An OnBehalfOf value, or None when the author asks for themselves.
    on_behalf_of: Mapped[str | None] = mapped_column(String(20), nullable=True)

    # Full-text search (using raw SQL for tsvector)
    # We'll handle this in migration with computed column

    __table_args__ = (
        Index(
            "idx_posts_feed",
            "urgency",
            "created_at",
            postgresql_where=text("status = 'active' AND deleted_at IS NULL"),
        ),
        Index("ix_posts_city_society_key", "city", "society_key"),
    )

    media_items: Mapped[list["PostMedia"]] = relationship(
        "PostMedia",
        back_populates="post",
        cascade="all, delete-orphan",
    )


def urgency_rank() -> ColumnElement[int]:
    """Sort key that orders posts by urgency severity, most severe first.

    `urgency` is stored as a string, so ordering by the column itself is
    alphabetical: `.desc()` yields normal > low > high > critical and sinks
    critical requests to the bottom of the feed. Map to an explicit rank.
    """
    return case(
        {
            PostUrgency.CRITICAL.value: 0,
            PostUrgency.HIGH.value: 1,
            PostUrgency.NORMAL.value: 2,
            PostUrgency.LOW.value: 3,
        },
        value=Post.urgency,
        else_=4,
    )


class PostMedia(Base, TimestampMixin):
    """Post media attachments."""

    __tablename__ = "post_media"

    id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True), primary_key=True, default=uuid4)
    post_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("posts.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    s3_key: Mapped[str] = mapped_column(String(500), nullable=False)
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    content_type: Mapped[str] = mapped_column(String(50), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)

    post: Mapped["Post"] = relationship("Post", back_populates="media_items")


class VoteDecision(str, Enum):
    """Community-verification vote decision."""

    APPROVE = "approve"
    REJECT = "reject"
    NEEDS_INFO = "needs_info"


class PostVerificationVote(Base, TimestampMixin):
    """A single community member's vote on a SUBMITTED post.

    Three APPROVE votes from distinct verified users flip the post to ACTIVE.
    A REJECT or NEEDS_INFO vote is informational unless an admin acts on it.
    """

    __tablename__ = "post_verification_votes"

    id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True), primary_key=True, default=uuid4)
    post_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("posts.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    voter_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    decision: Mapped[str] = mapped_column(String(20), nullable=False)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    __table_args__ = (UniqueConstraint("post_id", "voter_id", name="uq_post_vote_once_per_user"),)
