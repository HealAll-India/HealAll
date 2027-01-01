"""Post schemas."""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, BaseModel, Field, StringConstraints, model_validator

from app.models.post import OnBehalfOf, PostCategory, PostUrgency
from app.schemas.common import NotNull
from app.services.society import MAX_LENGTH, clean_society

PINCODE_PATTERN = r"^[1-9][0-9]{5}$"  # India 6-digit, no leading zero

# Two decimal places is roughly 1 km: enough to show the area on a map
# without pointing at a door.
AREA_COORD_DECIMALS = 2


Society = Annotated[str | None, Field(max_length=MAX_LENGTH), AfterValidator(clean_society)]
# Our apps send two: comments and dm_with_consent.
ContactPrefs = Annotated[dict[Annotated[str, StringConstraints(max_length=50)], bool] | None, Field(max_length=20)]


def _require_consent(on_behalf_of: OnBehalfOf | None, consent: bool) -> None:
    """Asking for someone else needs their OK (a guardian's, for a child)."""
    if on_behalf_of is not None and not consent:
        raise ValueError("Confirm that the person you're asking for is OK with it.")


def area_coordinate(value: float | None) -> float | None:
    """Round a coordinate to area level, or pass ``None`` through."""
    return None if value is None else round(value, AREA_COORD_DECIMALS)


class CreatePostRequest(BaseModel):
    """Create a new help request post.

    Location is mandatory on new posts:
    - `city` + `address` + `pincode` are required.
    - `latitude` + `longitude` are optional (set when the user pins on the map).
      If either coordinate is provided, both must be.
    - `society` is optional and never includes a tower or flat.

    `on_behalf_of` is set when the request is for someone else, and then
    `on_behalf_consent` must be true.
    """

    title: str = Field(..., min_length=5, max_length=200)
    description: str = Field(..., min_length=20, max_length=5000)
    category: PostCategory
    urgency: PostUrgency = PostUrgency.NORMAL
    city: str = Field(..., min_length=2, max_length=100)
    address: str = Field(..., min_length=3, max_length=300)
    pincode: str = Field(..., pattern=PINCODE_PATTERN)
    society: Society = None
    latitude: float | None = Field(None, ge=-90, le=90)
    longitude: float | None = Field(None, ge=-180, le=180)
    contact_prefs: ContactPrefs = None
    on_behalf_of: OnBehalfOf | None = None
    on_behalf_consent: bool = False

    @model_validator(mode="after")
    def coords_paired(self) -> "CreatePostRequest":
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("latitude and longitude must be set together")
        return self

    @model_validator(mode="after")
    def consent_given(self) -> "CreatePostRequest":
        _require_consent(self.on_behalf_of, self.on_behalf_consent)
        return self


class UpdatePostRequest(BaseModel):
    """Update a post."""

    title: Annotated[str | None, Field(min_length=5, max_length=200), NotNull] = None
    description: Annotated[str | None, Field(min_length=20, max_length=5000), NotNull] = None
    category: Annotated[PostCategory | None, NotNull] = None
    urgency: Annotated[PostUrgency | None, NotNull] = None
    address: str | None = Field(None, min_length=3, max_length=300)
    pincode: str | None = Field(None, pattern=PINCODE_PATTERN)
    society: Society = None
    latitude: float | None = Field(None, ge=-90, le=90)
    longitude: float | None = Field(None, ge=-180, le=180)
    contact_prefs: ContactPrefs = None
    # Sent as null, these two clear what was there.
    on_behalf_of: OnBehalfOf | None = None
    on_behalf_consent: bool = False

    @model_validator(mode="after")
    def coords_paired(self) -> "UpdatePostRequest":
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("latitude and longitude must be set together")
        return self

    @model_validator(mode="after")
    def consent_given(self) -> "UpdatePostRequest":
        _require_consent(self.on_behalf_of, self.on_behalf_consent)
        return self


class AuthorInfo(BaseModel):
    """Post author information."""

    id: UUID
    name: str
    verification_level: int
    # Whether their ID was checked. None while ID checks are off.
    id_verified: bool | None = None


class PostCaseInfo(BaseModel):
    """The case behind a post, as the member asking stands to it."""

    id: UUID
    # Whether people can offer to help on it right now.
    open: bool
    # The member's own offer, if they made one: only "active" is on the case.
    helper_status: Literal["pending", "active", "declined", "withdrawn"] | None = None
    # After a no: when they can ask again. None once they can.
    ask_again_at: datetime | None = None
    # Being accepted isn't enough: the exact address waits until the member's ID is verified.
    needs_id: bool = False
    # They joined without an invite code, and need one before they can offer.
    needs_invite: bool = False


class PostResponse(BaseModel):
    """Post response."""

    id: UUID
    title: str
    description: str
    category: str
    urgency: str
    city: str
    address: str | None = None
    pincode: str | None = None
    society: str | None = None
    # Everyone sees that a request is for someone else. Who that is to the
    # author goes only to the author.
    for_someone_else: bool = False
    on_behalf_of: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    # "exact" for the author, admins, the verifiers who checked the post, the
    # case's coordinator and helpers the author accepted (with a verified ID,
    # while ID checks are on); "area" (no street
    # address, pin rounded to about 1 km) for everyone else.
    location_precision: Literal["exact", "area"] = "exact"
    status: str
    author: AuthorInfo
    # Only when reading a single post that has a case.
    case: PostCaseInfo | None = None
    created_at: datetime
    updated_at: datetime


class PostSummary(BaseModel):
    """Post summary for feed."""

    id: UUID
    title: str
    description: str  # Will be truncated in service layer
    category: str
    urgency: str
    city: str
    pincode: str | None = None
    society: str | None = None
    for_someone_else: bool = False
    status: str
    author: AuthorInfo
    created_at: datetime


class SocietyOption(BaseModel):
    """A society named on open requests in a city."""

    name: str
    count: int


class SocietyListResponse(BaseModel):
    """Societies to filter by or pick from."""

    items: list[SocietyOption]


class FeedResponse(BaseModel):
    """Feed response with pagination."""

    items: list[PostSummary]
    page: int
    per_page: int
    total: int
    has_next: bool
