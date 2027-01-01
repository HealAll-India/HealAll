"""Accept-first helping: asking opens nothing until the post's author says yes."""

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import UserRole
from app.core.security import create_access_token
from app.models.case import Case, CaseHelper, CaseHelperStatus, CaseStatus
from app.models.post import Post, PostStatus
from app.models.privacy import UserBlock
from app.models.user import User

ADDRESS = "12 Lotus Lane, Flat 4B"


async def _user(db: AsyncSession, suffix: str, name: str, *extra_roles: UserRole) -> User:
    user = User(
        name=name,
        phone=f"+91455555{suffix}",
        email=f"case_helper_{suffix}@example.com",
        city="Pune",
        age_range="25-34",
        roles=[UserRole.HELPER.value, UserRole.HELP_SEEKER.value, *(role.value for role in extra_roles)],
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


def _auth(user: User) -> dict[str, str]:
    token = create_access_token(subject=str(user.id), roles=user.roles, verification_level=user.verification_level)
    return {"Authorization": f"Bearer {token}"}


async def _status(db: AsyncSession, case: Case, user: User) -> str | None:
    result = await db.execute(
        select(CaseHelper.status)
        .where(CaseHelper.case_id == case.id, CaseHelper.user_id == user.id)
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def _block(db: AsyncSession, blocker: User, blocked: User) -> None:
    db.add(UserBlock(blocker_id=blocker.id, blocked_id=blocked.id))
    await db.commit()


async def _set_case_status(db: AsyncSession, case: Case, status: CaseStatus) -> None:
    case.status = status.value
    await db.commit()
    await db.refresh(case)


@pytest.fixture
async def asha(db_session: AsyncSession) -> User:
    """Asked for help."""
    return await _user(db_session, "0001", "Asha Patil")


@pytest.fixture
async def ravi(db_session: AsyncSession) -> User:
    """Wants to help."""
    return await _user(db_session, "0002", "Ravi Kumar")


@pytest.fixture
async def case(db_session: AsyncSession, asha: User) -> Case:
    post = Post(
        author_id=asha.id,
        title="Groceries for a week",
        description="I can't leave the house for a week and need groceries.",
        category="on_ground",
        urgency="normal",
        city="Pune",
        address=ADDRESS,
        pincode="411001",
        latitude=18.520430,
        longitude=73.856744,
        status=PostStatus.ACTIVE.value,
    )
    db_session.add(post)
    await db_session.flush()
    case = Case(post_id=post.id, status=CaseStatus.ACTIVE.value)
    db_session.add(case)
    await db_session.commit()
    await db_session.refresh(case)
    return case


class Actor:
    """One member's calls about one case."""

    def __init__(self, client: AsyncClient, case: Case, user: User):
        self.client, self.user, self.headers = client, user, _auth(user)
        self.post_url, self.case_url = f"/v1/posts/{case.post_id}", f"/v1/cases/{case.id}"

    async def post(self) -> dict:
        response = await self.client.get(self.post_url, headers=self.headers)
        assert response.status_code == 200, response.text
        return response.json()

    async def sees_address(self) -> bool:
        data = await self.post()
        exact = data["location_precision"] == "exact"
        # The street address and the exact pin always go together.
        assert (data["address"] == ADDRESS) is exact
        assert (data["latitude"] == 18.520430) is exact
        assert exact or ADDRESS not in str(data)
        return exact

    async def offer(self):
        return await self.client.post(f"{self.case_url}/helpers", headers=self.headers)

    async def answer(self, helper: User | UUID, verb: str):
        helper_id = helper.id if isinstance(helper, User) else helper
        return await self.client.post(f"{self.case_url}/helpers/{helper_id}/{verb}", headers=self.headers)

    async def remove(self, helper: User):
        return await self.client.delete(f"{self.case_url}/helpers/{helper.id}", headers=self.headers)

    async def helpers(self):
        return await self.client.get(f"{self.case_url}/helpers", headers=self.headers)

    async def case(self):
        return await self.client.get(self.case_url, headers=self.headers)


@pytest.fixture
def author(client: AsyncClient, case: Case, asha: User) -> Actor:
    return Actor(client, case, asha)


@pytest.fixture
def helper(client: AsyncClient, case: Case, ravi: User) -> Actor:
    return Actor(client, case, ravi)


@pytest.mark.asyncio
async def test_offering_opens_nothing_until_the_author_accepts(author: Actor, helper: Actor, case: Case):
    assert await helper.sees_address() is False

    offered = await helper.offer()
    assert offered.status_code == 201
    assert offered.json()["status"] == "pending"

    # Still an outsider: no address, no case, no notes, and not counted as a helper.
    assert await helper.sees_address() is False
    assert (await helper.case()).status_code == 403
    notes_url = f"{helper.case_url}/notes"
    assert (await helper.client.get(notes_url, headers=helper.headers)).status_code == 403
    wrote = await helper.client.post(notes_url, json={"body": "On my way."}, headers=helper.headers)
    assert wrote.status_code == 403
    listing = await helper.client.get("/v1/cases", headers=helper.headers)
    assert listing.json()["items"] == []
    assert (await author.case()).json()["helper_count"] == 0

    accepted = await author.answer(helper.user, "accept")
    assert accepted.status_code == 200
    assert accepted.json()["status"] == "active"

    assert await helper.sees_address() is True
    seen = (await helper.case()).json()
    assert (seen["helper_count"], seen["viewer_is_helper"], seen["viewer_has_offered"]) == (1, True, False)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "role", [None, UserRole.CASE_VERIFIER, UserRole.MODERATOR, UserRole.ADMIN, UserRole.HEAD_ADMIN]
)
async def test_only_the_author_can_answer(
    client: AsyncClient, db_session: AsyncSession, helper: Actor, case: Case, role: UserRole | None
):
    """Not another member, not staff, not the coordinator."""
    await helper.offer()
    someone = await _user(db_session, "0003", "Meera Shah", *([role] if role else []))
    case.owner_id = someone.id
    await db_session.commit()

    other = Actor(client, case, someone)
    assert (await other.answer(helper.user, "accept")).status_code == 403
    assert (await other.answer(helper.user, "decline")).status_code == 403
    removal = await other.remove(helper.user)
    assert removal.status_code == 403
    assert (await other.helpers()).status_code == 403
    assert await _status(db_session, case, helper.user) == "pending"
    assert await helper.sees_address() is False


@pytest.mark.asyncio
async def test_helpers_cannot_accept_themselves(db_session: AsyncSession, helper: Actor, case: Case):
    await helper.offer()
    assert (await helper.answer(helper.user, "accept")).status_code == 403
    assert await helper.sees_address() is False


@pytest.mark.asyncio
async def test_staff_who_offer_also_wait_for_the_author(client: AsyncClient, db_session: AsyncSession, case: Case):
    admin = Actor(client, case, await _user(db_session, "0003", "Meera Shah", UserRole.ADMIN))
    assert (await admin.offer()).json()["status"] == "pending"
    seen = (await admin.case()).json()
    assert (seen["viewer_is_helper"], seen["viewer_has_offered"], seen["waiting_count"]) == (False, True, 0)
    assert seen["ask_again_at"] is None


@pytest.mark.asyncio
async def test_the_case_tells_declined_staff_when_they_can_ask_again(
    client: AsyncClient, db_session: AsyncSession, author: Actor, case: Case
):
    admin = Actor(client, case, await _user(db_session, "0003", "Meera Shah", UserRole.ADMIN))
    await admin.offer()
    await author.answer(admin.user, "decline")
    seen = (await admin.case()).json()
    assert seen["viewer_has_offered"] is False
    assert seen["ask_again_at"] is not None
    assert seen["ask_again_at"] == (await admin.post())["case"]["ask_again_at"]


@pytest.mark.asyncio
@pytest.mark.parametrize("state", ["suspended", "deleted"])
async def test_offers_from_members_who_are_gone_are_not_waiting(
    db_session: AsyncSession, author: Actor, helper: Actor, state: str
):
    await helper.offer()
    assert (await author.case()).json()["waiting_count"] == 1
    if state == "suspended":
        helper.user.is_active = False
    else:
        helper.user.deleted_at = datetime.now(UTC)
    await db_session.commit()

    assert (await author.case()).json()["waiting_count"] == 0
    assert (await author.helpers()).json() == []
    assert (await author.answer(helper.user, "accept")).status_code == 409


@pytest.mark.asyncio
async def test_declined_offers_stay_out_and_can_ask_again_after_a_week(
    db_session: AsyncSession, author: Actor, helper: Actor, case: Case
):
    await helper.offer()
    declined = await author.answer(helper.user, "decline")
    assert declined.status_code == 200
    assert declined.json()["status"] == "declined"
    assert await helper.sees_address() is False
    told = (await helper.post())["case"]
    assert told["helper_status"] == "declined"
    wait = datetime.fromisoformat(told["ask_again_at"]) - datetime.now(UTC)
    assert timedelta(days=6, hours=23) < wait <= timedelta(days=7)

    # A no can't be turned into a yes later, and asking again has to wait.
    assert (await author.answer(helper.user, "accept")).status_code == 409
    assert (await helper.offer()).status_code == 429

    row = (await db_session.execute(select(CaseHelper).where(CaseHelper.case_id == case.id))).scalar_one()
    await db_session.refresh(row)
    row.withdrawn_at = datetime.now(UTC) - timedelta(days=7, minutes=1)
    await db_session.commit()
    assert (await helper.post())["case"]["ask_again_at"] is None
    again = await helper.offer()
    assert again.status_code == 201
    assert (again.json()["status"], again.json()["withdrawn_at"]) == ("pending", None)


@pytest.mark.asyncio
async def test_leaving_ends_access_and_coming_back_needs_a_new_yes(author: Actor, helper: Actor):
    await helper.offer()
    await author.answer(helper.user, "accept")
    assert await helper.sees_address() is True

    left = await helper.remove(helper.user)
    assert left.json()["status"] == "withdrawn"
    assert await helper.sees_address() is False

    assert (await helper.offer()).json()["status"] == "pending"
    assert await helper.sees_address() is False


@pytest.mark.asyncio
async def test_a_taken_back_offer_cannot_be_accepted(author: Actor, helper: Actor):
    await helper.offer()
    removal = await helper.remove(helper.user)
    assert removal.status_code == 200
    assert (await author.answer(helper.user, "accept")).status_code == 409
    assert await helper.sees_address() is False


@pytest.mark.asyncio
async def test_the_author_can_take_a_helper_off_the_case(author: Actor, helper: Actor):
    await helper.offer()
    await author.answer(helper.user, "accept")

    removed = await author.remove(helper.user)
    assert removed.json()["status"] == "declined"
    assert await helper.sees_address() is False
    assert (await helper.case()).status_code == 403
    assert (await helper.offer()).status_code == 429


@pytest.mark.asyncio
@pytest.mark.parametrize("no", ["decline", "remove"])
async def test_a_no_to_someone_who_also_coordinates_ends_both(
    db_session: AsyncSession, author: Actor, helper: Actor, case: Case, no: str
):
    """The coordinator sees the address too, so the author's no must not leave them that way in."""
    await helper.offer()
    if no == "remove":
        await author.answer(helper.user, "accept")
    case.owner_id = helper.user.id
    await db_session.commit()
    assert await helper.sees_address() is True

    said_no = author.remove(helper.user) if no == "remove" else author.answer(helper.user, "decline")
    assert (await said_no).status_code == 200
    assert await helper.sees_address() is False
    assert (await helper.case()).status_code == 403
    assert (await author.case()).json()["owner"] is None


@pytest.mark.asyncio
async def test_a_coordinator_who_stops_helping_still_coordinates(
    db_session: AsyncSession, author: Actor, helper: Actor, case: Case
):
    await helper.offer()
    await author.answer(helper.user, "accept")
    case.owner_id = helper.user.id
    await db_session.commit()

    removal = await helper.remove(helper.user)
    assert removal.status_code == 200
    assert (await helper.case()).json()["owner"]["id"] == str(helper.user.id)


@pytest.mark.asyncio
async def test_other_members_cannot_remove_a_helper(
    client: AsyncClient, db_session: AsyncSession, author: Actor, helper: Actor, case: Case
):
    await helper.offer()
    await author.answer(helper.user, "accept")
    stranger = Actor(client, case, await _user(db_session, "0003", "Meera Shah"))
    removal = await stranger.remove(helper.user)
    assert removal.status_code == 403
    assert await helper.sees_address() is True


@pytest.mark.asyncio
async def test_offering_twice_is_refused(author: Actor, helper: Actor):
    assert (await helper.offer()).status_code == 201
    assert (await helper.offer()).status_code == 409
    await author.answer(helper.user, "accept")
    assert (await helper.offer()).status_code == 409


@pytest.mark.asyncio
async def test_asking_to_join_is_limited_across_cases(client: AsyncClient, helper: Actor):
    """Every offer notifies an author, so the limit can't start again with each case."""
    headers = {**helper.headers, "cf-connecting-ip": "203.0.113.20"}
    for _ in range(20):
        assert (await client.post(f"/v1/cases/{uuid4()}/helpers", headers=headers)).status_code == 404
    assert (await client.post(f"/v1/cases/{uuid4()}/helpers", headers=headers)).status_code == 429


@pytest.mark.asyncio
async def test_authors_cannot_help_on_their_own_request(author: Actor):
    assert (await author.offer()).status_code == 403


@pytest.mark.asyncio
@pytest.mark.parametrize("status", [CaseStatus.CLOSED, CaseStatus.CLOSURE_REQUESTED])
async def test_nobody_joins_a_closed_or_closing_case(
    db_session: AsyncSession, author: Actor, helper: Actor, case: Case, status: CaseStatus
):
    await helper.offer()
    await _set_case_status(db_session, case, status)

    assert (await author.answer(helper.user, "accept")).status_code == 409
    assert await helper.sees_address() is False
    # An offer nobody can accept isn't shown as waiting.
    assert (await author.helpers()).json() == []
    assert (await author.case()).json()["waiting_count"] == 0
    assert (await helper.post())["case"]["open"] is False


@pytest.mark.asyncio
async def test_a_closed_request_leaves_the_feed_until_it_reopens(
    client: AsyncClient, db_session: AsyncSession, author: Actor, helper: Actor, case: Case
):
    """Nobody is asked to help with something that's done; the page itself stays readable."""
    admin = _auth(await _user(db_session, "0009", "Anil Kapoor", UserRole.ADMIN))

    async def on_feed() -> bool:
        response = await client.get("/v1/feed", headers=helper.headers)
        return str(case.post_id) in [item["id"] for item in response.json()["items"]]

    async def close(headers: dict[str, str]) -> None:
        payload = {"resolution_type": "resolved", "closure_remarks": "The groceries came."}
        response = await client.post(f"{author.case_url}/close", json=payload, headers=headers)
        assert response.status_code == 200, response.text

    await close(author.headers)
    assert await on_feed()  # asking to close isn't closing

    await close(admin)
    assert not await on_feed()
    assert (await helper.post())["status"] == PostStatus.RESOLVED.value

    reopened = await client.post(f"{author.case_url}/reopen", headers=admin)
    assert reopened.status_code == 200
    assert await on_feed()
    assert (await helper.post())["status"] == PostStatus.ACTIVE.value


@pytest.mark.asyncio
@pytest.mark.parametrize("who", ["author", "helper", "both"])
async def test_blocked_members_can_neither_offer_nor_be_accepted(
    db_session: AsyncSession, author: Actor, helper: Actor, case: Case, asha: User, ravi: User, who: str
):
    await helper.offer()
    if who in {"author", "both"}:
        await _block(db_session, asha, ravi)
    if who in {"helper", "both"}:
        await _block(db_session, ravi, asha)

    assert (await author.answer(ravi, "accept")).status_code == 403
    assert (await author.helpers()).json() == []
    assert (await author.case()).json()["waiting_count"] == 0

    await helper.remove(ravi)
    assert (await helper.offer()).status_code == 403
    assert (await helper.client.get(helper.post_url, headers=helper.headers)).status_code == 404


@pytest.mark.asyncio
async def test_the_author_sees_who_is_waiting_and_who_is_helping(
    client: AsyncClient, db_session: AsyncSession, author: Actor, helper: Actor, case: Case
):
    second = Actor(client, case, await _user(db_session, "0003", "Meera Shah"))
    await helper.offer()
    await second.offer()
    await author.answer(helper.user, "accept")

    listed = (await author.helpers()).json()
    assert [(row["member"]["name"], row["status"]) for row in listed] == [
        ("Ravi Kumar", "active"),
        ("Meera Shah", "pending"),
    ]
    # Enough to decide on; no phone or email.
    assert set(listed[0]["member"]) == {"id", "name", "verification_level", "id_verified"}

    assert (await author.case()).json()["waiting_count"] == 1
    mine = await client.get("/v1/cases", headers=author.headers)
    assert mine.json()["items"][0]["waiting_count"] == 1
    # Helpers don't learn who else is asking.
    assert (await helper.case()).json()["waiting_count"] == 0
    assert (await helper.helpers()).status_code == 403


@pytest.mark.asyncio
async def test_the_post_tells_each_member_their_own_place(
    client: AsyncClient, db_session: AsyncSession, author: Actor, helper: Actor, case: Case
):
    stranger = Actor(client, case, await _user(db_session, "0003", "Meera Shah"))
    await helper.offer()

    expected = {"id": str(case.id), "open": True, "ask_again_at": None, "needs_id": False, "needs_invite": False}
    assert (await helper.post())["case"] == {**expected, "helper_status": "pending"}
    assert (await stranger.post())["case"] == {**expected, "helper_status": None}
    assert (await author.post())["case"] == {**expected, "helper_status": None}


@pytest.mark.asyncio
async def test_answering_someone_who_never_offered_is_404(author: Actor):
    assert (await author.answer(uuid4(), "accept")).status_code == 404
    assert (await author.answer(uuid4(), "decline")).status_code == 404


def test_new_rows_wait_by_default():
    """A row made without a status must not open the address."""
    assert CaseHelper.__table__.c.status.default.arg == CaseHelperStatus.PENDING.value
