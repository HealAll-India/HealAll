"""Who sees a request's exact address: the people on its case and admins, not every member of staff."""

import asyncio

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.constants import UserRole
from app.core.exceptions import ForbiddenException
from app.core.security import create_access_token
from app.models.case import Case, CaseHelper, CaseHelperStatus, CaseStatus
from app.models.post import Post, PostStatus
from app.models.privacy import UserBlock
from app.models.user import User
from app.models.verification import Verification, VerificationDecision
from app.services import case_helper_service, case_service, user_service, verification_service

ADDRESS = "12 Lotus Lane, Flat 4B"
VERIFIER = UserRole.CASE_VERIFIER.value
MODERATOR = UserRole.MODERATOR.value
ADMIN = UserRole.ADMIN.value
HEAD_ADMIN = UserRole.HEAD_ADMIN.value


async def _user(db: AsyncSession, suffix: str, *roles: str) -> User:
    user = User(
        name=f"Member {suffix}",
        phone=f"+91466666{suffix}",
        email=f"address_{suffix}@example.com",
        city="Pune",
        age_range="25-34",
        roles=[UserRole.HELPER.value, *roles],
    )
    db.add(user)
    await db.flush()
    return user


async def _live_case(db: AsyncSession, author: User, checked_by: User) -> Case:
    """A request on the feed, approved by ``checked_by``."""
    post = Post(
        author_id=author.id,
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
    db.add(post)
    await db.flush()
    case = Case(post_id=post.id, status=CaseStatus.ACTIVE.value)
    db.add_all([case, _checked(post.id, checked_by, VerificationDecision.VERIFIED)])
    await db.flush()
    return case


def _checked(post_id, verifier: User, decision: VerificationDecision) -> Verification:
    return Verification(post_id=post_id, verifier_id=verifier.id, decision=decision.value, remarks="Checked it.")


def _auth(user: User) -> dict[str, str]:
    token = create_access_token(subject=str(user.id), roles=user.roles, verification_level=user.verification_level)
    return {"Authorization": f"Bearer {token}"}


async def _sees_address(client: AsyncClient, case: Case, user: User) -> bool:
    response = await client.get(f"/v1/posts/{case.post_id}", headers=_auth(user))
    assert response.status_code == 200, response.text
    data = response.json()
    if data["location_precision"] == "exact":
        assert (data["address"], data["latitude"], data["longitude"]) == (ADDRESS, 18.520430, 73.856744)
        return True
    assert (data["address"], data["latitude"], data["longitude"]) == (None, 18.52, 73.86)
    assert ADDRESS not in response.text
    return False


@pytest.fixture
async def case(db_session: AsyncSession) -> Case:
    """Approved by a verifier nobody else in these tests is."""
    author = await _user(db_session, "0001", UserRole.HELP_SEEKER.value)
    case = await _live_case(db_session, author, await _user(db_session, "0002", VERIFIER))
    await db_session.commit()
    return case


async def _someone(db: AsyncSession, *roles: str) -> User:
    """A member with ``roles`` who checked another request, and not the one in ``case``."""
    someone = await _user(db, "0003", *roles)
    await _live_case(db, await _user(db, "0004", UserRole.HELP_SEEKER.value), someone)
    await db.commit()
    return someone


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("roles", "sees"),
    [
        ([ADMIN], True),
        ([HEAD_ADMIN], True),
        ([MODERATOR, ADMIN], True),
        ([VERIFIER], False),
        ([MODERATOR], False),
        ([VERIFIER, MODERATOR], False),
        ([UserRole.CASE_OWNER.value], False),
        ([], False),
    ],
)
async def test_a_role_alone_opens_the_address_for_admins_only(
    client: AsyncClient, db_session: AsyncSession, case: Case, roles: list[str], sees: bool
):
    assert await _sees_address(client, case, await _someone(db_session, *roles)) is sees


@pytest.mark.asyncio
@pytest.mark.parametrize("decision", list(VerificationDecision))
@pytest.mark.parametrize(
    ("roles", "sees"),
    [
        ([VERIFIER], True),
        ([VERIFIER, MODERATOR], True),
        # Checked it as a verifier, and isn't one any more.
        ([MODERATOR], False),
        ([], False),
    ],
)
async def test_a_verifier_who_checked_the_request_sees_its_address(
    client: AsyncClient,
    db_session: AsyncSession,
    case: Case,
    decision: VerificationDecision,
    roles: list[str],
    sees: bool,
):
    someone = await _someone(db_session, *roles)
    # Twice, like asking for more info and then deciding.
    db_session.add_all([_checked(case.post_id, someone, decision) for _ in range(2)])
    await db_session.commit()
    assert await _sees_address(client, case, someone) is sees


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("role", "checked_it", "allowed"),
    [(VERIFIER, False, False), (VERIFIER, True, True), (ADMIN, False, True), (MODERATOR, True, False)],
)
async def test_only_admins_and_verifiers_on_the_case_choose_its_coordinator(
    client: AsyncClient, db_session: AsyncSession, case: Case, role: str, checked_it: bool, allowed: bool
):
    """Coordinators see the address, so this mustn't be a way in for staff with no link to the case."""
    someone = await _someone(db_session, role)
    friend = await _user(db_session, "0005")
    if checked_it:
        db_session.add(_checked(case.post_id, someone, VerificationDecision.VERIFIED))
    await db_session.commit()

    for chosen in (friend, someone):
        response = await client.patch(f"/v1/cases/{case.id}", json={"owner_id": str(chosen.id)}, headers=_auth(someone))
        assert response.status_code == (200 if allowed else 403), response.text
        assert await _sees_address(client, case, chosen) is allowed


async def _choose_coordinator(client: AsyncClient, case: Case, by: User, chosen: User | None) -> int:
    payload = {"owner_id": str(chosen.id) if chosen else None}
    return (await client.patch(f"/v1/cases/{case.id}", json=payload, headers=_auth(by))).status_code


@pytest.mark.asyncio
async def test_the_author_can_always_end_coordinating(client: AsyncClient, db_session: AsyncSession, case: Case):
    """Ending it is all the author can do, and other members can't even do that."""
    post = await db_session.get(Post, case.post_id)
    author = await db_session.get(User, post.author_id)
    coordinator, stranger = await _user(db_session, "0005"), await _user(db_session, "0006")
    case.owner_id = coordinator.id
    await db_session.commit()

    assert await _choose_coordinator(client, case, stranger, None) == 403
    assert await _choose_coordinator(client, case, author, stranger) == 403
    assert await _sees_address(client, case, coordinator) is True
    assert await _choose_coordinator(client, case, author, None) == 200
    assert await _sees_address(client, case, coordinator) is False


@pytest.mark.asyncio
async def test_the_author_ends_coordinating_only_for_the_coordinator_they_saw(
    client: AsyncClient, db_session: AsyncSession, case: Case
):
    """Someone else may have been chosen since the author opened the case."""
    post = await db_session.get(Post, case.post_id)
    author = await db_session.get(User, post.author_id)
    before, now = await _user(db_session, "0005"), await _user(db_session, "0006")
    case.owner_id = now.id
    await db_session.commit()

    async def end(seen: User | None) -> int:
        payload = {"owner_id": None, "seen_owner_id": str(seen.id) if seen else None}
        return (await client.patch(f"/v1/cases/{case.id}", json=payload, headers=_auth(author))).status_code

    assert await end(before) == 409
    # From a page opened before there was one.
    assert await end(None) == 409
    assert await _sees_address(client, case, now) is True
    assert await end(now) == 200
    assert await _sees_address(client, case, now) is False
    # Already done, by another tab say.
    assert await end(now) == 409
    assert await end(None) == 200


@pytest.mark.asyncio
@pytest.mark.parametrize("on_the_case", [False, True])
async def test_only_verifiers_on_the_case_close_or_reopen_it(
    client: AsyncClient, db_session: AsyncSession, case: Case, on_the_case: bool
):
    """Closing takes the request off the feed, and others can't read why someone asked for it."""
    verifier, admin = await _user(db_session, "0005", VERIFIER), await _user(db_session, "0006", ADMIN)
    if on_the_case:
        db_session.add(_checked(case.post_id, verifier, VerificationDecision.VERIFIED))
    await db_session.commit()
    url, payload = f"/v1/cases/{case.id}", {"resolution_type": "resolved", "closure_remarks": "All done."}

    async def feed_shows_it() -> bool:
        feed = await client.get("/v1/feed", headers=_auth(verifier))
        assert feed.status_code == 200, feed.text
        return str(case.post_id) in feed.text

    allowed = 200 if on_the_case else 403
    assert (await client.post(f"{url}/close", json=payload, headers=_auth(verifier))).status_code == allowed
    assert await feed_shows_it() is (not on_the_case)
    if not on_the_case:
        assert (await client.post(f"{url}/close", json=payload, headers=_auth(admin))).status_code == 200
    assert (await client.post(f"{url}/reopen", headers=_auth(verifier))).status_code == allowed
    assert await feed_shows_it() is on_the_case


@pytest.mark.asyncio
@pytest.mark.parametrize("on_the_case", [False, True])
async def test_only_verifiers_on_the_case_take_helpers_off_it(
    client: AsyncClient, db_session: AsyncSession, case: Case, on_the_case: bool
):
    """It keeps the helper from asking again for a week, though the author said yes to them."""
    verifier, admin = await _user(db_session, "0005", VERIFIER), await _user(db_session, "0006", ADMIN)
    helper = await _user(db_session, "0007")
    db_session.add(CaseHelper(case_id=case.id, user_id=helper.id, status=CaseHelperStatus.ACTIVE.value))
    if on_the_case:
        db_session.add(_checked(case.post_id, verifier, VerificationDecision.VERIFIED))
    await db_session.commit()

    url = f"/v1/cases/{case.id}/helpers/{helper.id}"
    by_verifier = await client.delete(url, headers=_auth(verifier))
    assert by_verifier.status_code == (200 if on_the_case else 403)
    assert await _sees_address(client, case, helper) is (not on_the_case)
    if not on_the_case:
        by_admin = await client.delete(url, headers=_auth(admin))
        assert by_admin.status_code == 200


@pytest.mark.asyncio
@pytest.mark.parametrize("author_blocked_them", [True, False])
async def test_a_blocked_member_cannot_be_made_coordinator(
    client: AsyncClient, db_session: AsyncSession, case: Case, author_blocked_them: bool
):
    post = await db_session.get(Post, case.post_id)
    admin, member = await _user(db_session, "0005", ADMIN), await _user(db_session, "0006")
    pair = (post.author_id, member.id) if author_blocked_them else (member.id, post.author_id)
    db_session.add(UserBlock(blocker_id=pair[0], blocked_id=pair[1]))
    await db_session.commit()
    assert await _choose_coordinator(client, case, admin, member) == 403
    assert (await client.get(f"/v1/posts/{case.post_id}", headers=_auth(member))).status_code == 404


@pytest.mark.asyncio
@pytest.mark.parametrize("author_blocks", [True, False])
@pytest.mark.parametrize("place", ["active", "pending", "coordinator", "active on a closed case"])
async def test_blocking_takes_the_two_off_each_others_cases(
    client: AsyncClient, db_session: AsyncSession, case: Case, place: str, author_blocks: bool
):
    post = await db_session.get(Post, case.post_id)
    author = await db_session.get(User, post.author_id)
    member, bystander = await _user(db_session, "0005"), await _user(db_session, "0006")
    own_case = await _live_case(db_session, member, await _user(db_session, "0007", VERIFIER))
    if place == "coordinator":
        case.owner_id = member.id
    else:
        db_session.add(CaseHelper(case_id=case.id, user_id=member.id, status=place.split()[0]))
    if "closed" in place:
        case.status = CaseStatus.CLOSED.value
    # The author helps the member too. Someone else helps them both, and stays.
    active = CaseHelperStatus.ACTIVE.value
    db_session.add_all(CaseHelper(case_id=c.id, user_id=bystander.id, status=active) for c in (case, own_case))
    db_session.add(CaseHelper(case_id=own_case.id, user_id=author.id, status=active))
    await db_session.commit()
    assert await _sees_address(client, case, member) is (place != "pending")

    blocker, blocked = (author, member) if author_blocks else (member, author)
    response = await client.post(f"/v1/users/{blocked.id}/block", headers=_auth(blocker))
    assert response.status_code == 201, response.text

    async def check(during_the_block: bool) -> None:
        for on, gone in ((case, member), (own_case, author)):
            if during_the_block:
                assert (await client.get(f"/v1/posts/{on.post_id}", headers=_auth(gone))).status_code == 404
            else:
                assert await _sees_address(client, on, gone) is False
            assert (await client.get(f"/v1/cases/{on.id}/notes", headers=_auth(gone))).status_code == 403
            assert await _sees_address(client, on, bystander) is True

    await check(during_the_block=True)
    # They can't get it back by being unblocked, only by a new yes.
    unblocked = await client.delete(f"/v1/users/{blocked.id}/block", headers=_auth(blocker))
    assert unblocked.status_code == 204
    await check(during_the_block=False)
    if place in {"active", "pending"}:
        asked = await client.post(f"/v1/cases/{case.id}/helpers", headers=_auth(member))
        # A no from the author counts for a week. Someone who left can ask again.
        assert asked.status_code == (429 if author_blocks else 201), asked.text


@pytest.mark.asyncio
@pytest.mark.parametrize("first", ["the block", "the coordinator"])
async def test_a_block_and_choosing_a_coordinator_at_once(
    engine, until_blocked, db_session: AsyncSession, case: Case, first: str
):
    post = await db_session.get(Post, case.post_id)
    admin, member = await _user(db_session, "0005", ADMIN), await _user(db_session, "0006")
    author_id = post.author_id
    await db_session.commit()

    async def block(db: AsyncSession) -> None:
        await user_service.block_user(db, author_id, member.id)
        await case_helper_service.part_ways(db, author_id, member.id)

    async def choose(db: AsyncSession) -> None:
        await case_service.update_case_owner(db, case.id, admin, member.id)

    sooner, later = (block, choose) if first == "the block" else (choose, block)
    async with AsyncSession(engine) as one, AsyncSession(engine) as two:
        one_pid, two_pid = [await db.scalar(select(func.pg_backend_pid())) for db in (one, two)]
        await sooner(one)
        waiting = asyncio.create_task(later(two))
        await until_blocked(two_pid, one_pid)
        await one.commit()
        if later is choose:
            with pytest.raises(ForbiddenException):
                await waiting
        else:
            await waiting
            await two.commit()

    await db_session.refresh(case)
    assert case.owner_id is None


@pytest.fixture
async def submitted(db_session: AsyncSession) -> Post:
    """A request nobody has checked yet."""
    post = Post(
        author_id=(await _user(db_session, "0001")).id,
        title="Groceries for a week",
        description="I can't leave the house for a week and need groceries.",
        category="on_ground",
        urgency="normal",
        city="Pune",
        address=ADDRESS,
        status=PostStatus.SUBMITTED.value,
    )
    db_session.add(post)
    await db_session.commit()
    return post


@pytest.mark.asyncio
@pytest.mark.parametrize("checker_blocked", [False, True])
async def test_a_case_that_starts_during_a_block_comes_after_it(
    engine, until_blocked, db_session: AsyncSession, submitted: Post, checker_blocked: bool
):
    """Otherwise the block misses the new case, and who was blocked could check it, or be made its coordinator."""
    checker, member = await _user(db_session, "0002", VERIFIER), await _user(db_session, "0006")
    admin, author_id = await _user(db_session, "0005", ADMIN), submitted.author_id
    await db_session.commit()
    blocked = checker if checker_blocked else member

    async with AsyncSession(engine) as blocking, AsyncSession(engine) as checking:
        blocking_pid, checking_pid = [await db.scalar(select(func.pg_backend_pid())) for db in (blocking, checking)]
        await user_service.block_user(blocking, author_id, blocked.id)
        await case_helper_service.part_ways(blocking, author_id, blocked.id)
        waiting = asyncio.create_task(
            verification_service.apply_verification_decision(
                checking, submitted.id, checker, VerificationDecision.VERIFIED, "Checked it."
            )
        )
        await until_blocked(checking_pid, blocking_pid)
        await blocking.commit()
        if checker_blocked:
            with pytest.raises(ForbiddenException):
                await waiting
            return
        _post, _verification, case = await waiting
        case_id = case.id
        await checking.commit()
        with pytest.raises(ForbiddenException):
            await case_service.update_case_owner(checking, case_id, admin, member.id)


@pytest.mark.asyncio
@pytest.mark.parametrize("author_blocked_them", [True, False])
@pytest.mark.parametrize("decision", ["verify", "request-info", "reject"])
async def test_after_a_block_only_admins_check_each_others_requests(
    client: AsyncClient, db_session: AsyncSession, submitted: Post, author_blocked_them: bool, decision: str
):
    """Checking a request opens its exact address. Admins see that anyway, so someone can always decide."""
    verifier, admin = await _user(db_session, "0002", VERIFIER), await _user(db_session, "0005", VERIFIER, ADMIN)
    for staff in (verifier, admin):
        pair = (submitted.author_id, staff.id) if author_blocked_them else (staff.id, submitted.author_id)
        db_session.add(UserBlock(blocker_id=pair[0], blocked_id=pair[1]))
    await db_session.commit()

    url, payload = f"/v1/verification/{submitted.id}/{decision}", {"remarks": "I called them and checked it."}
    assert (await client.post(url, json=payload, headers=_auth(verifier))).status_code == 403
    decided = await client.post(url, json=payload, headers=_auth(admin))
    assert decided.status_code == 200, decided.text


@pytest.mark.asyncio
async def test_a_helper_being_removed_cannot_become_coordinator_meanwhile(
    engine, until_blocked, db_session: AsyncSession, case: Case
):
    """Two requests at once: the author's no counts, though it isn't saved yet when the other one starts."""
    someone = await _someone(db_session, VERIFIER)
    db_session.add(CaseHelper(case_id=case.id, user_id=someone.id, status=CaseHelperStatus.ACTIVE.value))
    await db_session.commit()
    post = await db_session.get(Post, case.post_id)
    author = await db_session.get(User, post.author_id)

    async with AsyncSession(engine) as removing, AsyncSession(engine) as choosing:
        removing_pid, choosing_pid = [await db.scalar(select(func.pg_backend_pid())) for db in (removing, choosing)]
        await case_helper_service.withdraw_help_from_case(removing, case.id, someone.id, author)
        waiting = asyncio.create_task(case_service.update_case_owner(choosing, case.id, someone, someone.id))
        await until_blocked(choosing_pid, removing_pid)
        await removing.commit()
        with pytest.raises(ForbiddenException):
            await waiting

    await db_session.refresh(case)
    assert case.owner_id is None


@pytest.mark.asyncio
@pytest.mark.parametrize("id_checks", [False, True])
async def test_the_author_is_told_who_sees_the_address(
    client: AsyncClient, db_session: AsyncSession, case: Case, monkeypatch: pytest.MonkeyPatch, id_checks: bool
):
    """The helpers list answers for everyone at once, by the same rule as the request's own page."""
    monkeypatch.setattr(get_settings(), "ID_VERIFICATION_ENABLED", id_checks)
    accepted, waiting = CaseHelperStatus.ACTIVE, CaseHelperStatus.PENDING
    people = {
        "accepted": (await _user(db_session, "0010"), accepted, False, True),
        "accepted, no ID": (await _user(db_session, "0011"), accepted, True, not id_checks),
        "accepted, ID checked": (await _user(db_session, "0012"), accepted, True, True),
        "waiting": (await _user(db_session, "0013"), waiting, False, False),
        "waiting, coordinates": (await _user(db_session, "0014"), waiting, False, True),
        "waiting, admin": (await _user(db_session, "0015", ADMIN), waiting, False, True),
        "waiting, checked it": (await _user(db_session, "0016", VERIFIER), waiting, False, True),
        "waiting, checked another": (await _user(db_session, "0017", VERIFIER), waiting, False, False),
        "waiting, checked it, role gone": (await _user(db_session, "0018"), waiting, False, False),
    }
    people["accepted, ID checked"][0].verification_level = 2
    case.owner_id = people["waiting, coordinates"][0].id
    for who in ("waiting, checked it", "waiting, checked it, role gone"):
        db_session.add(_checked(case.post_id, people[who][0], VerificationDecision.VERIFIED))
    other = await _live_case(db_session, await _user(db_session, "0019"), people["waiting, checked another"][0])
    # Accepted on another request: that says nothing about this one.
    db_session.add(CaseHelper(case_id=other.id, user_id=people["waiting"][0].id, status=accepted.value))
    for user, status, needs_id, _ in people.values():
        db_session.add(CaseHelper(case_id=case.id, user_id=user.id, status=status.value, needs_id=needs_id))
    await db_session.commit()

    author = await db_session.scalar(select(User).join(Post, Post.author_id == User.id).where(Post.id == case.post_id))
    listed = await client.get(f"/v1/cases/{case.id}/helpers", headers=_auth(author))
    told = {row["member"]["id"]: row["sees_address"] for row in listed.json()}
    assert {who: told[str(user.id)] for who, (user, *_) in people.items()} == {
        who: sees for who, (*_, sees) in people.items()
    }
    for who, (user, *_, sees) in people.items():
        assert await _sees_address(client, case, user) is sees, who
