"""Integration tests for asking to close a case, confirming that and turning it down."""

import asyncio
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import Select, delete, func, select, update
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.case import Case, CaseClosure, CaseStatus
from app.models.post import Post, PostStatus
from app.models.user import User
from app.services import case_helper_service, case_service, user_service
from tests.integration.conftest import get_seeker_id, seed_case


@pytest.mark.asyncio
async def test_closing_reason_reaches_who_decides_not_the_whole_team(
    client: AsyncClient,
    db_session: AsyncSession,
    seeker_headers: dict[str, str],
    helper_headers: dict[str, str],
    other_user_headers: dict[str, str],
):
    """Verifiers and admins read why someone asked to close; a helper on the case doesn't."""
    from sqlalchemy import select

    from app.models.case import CaseHelper, CaseHelperStatus
    from app.models.user import User as UserModel
    from app.services import case_service

    async def member(phone: str) -> UserModel:
        return (await db_session.execute(select(UserModel).where(UserModel.phone == phone))).scalar_one()

    _post, case = await seed_case(db_session, await get_seeker_id(db_session))
    helper, admin = await member("+919000000002"), await member("+919000000003")
    admin.roles = [*admin.roles, "admin"]
    db_session.add(CaseHelper(case_id=case.id, user_id=helper.id, status=CaseHelperStatus.ACTIVE.value))
    await db_session.commit()
    url = f"/v1/cases/{case.id}"

    async def reason_for(headers: dict[str, str]) -> dict | None:
        response = await client.get(url, headers=headers)
        assert response.status_code == 200
        return response.json()["closure_request"]

    async def ask(remarks: str) -> None:
        payload = {"resolution_type": "withdrawn", "closure_remarks": remarks}
        response = await client.post(f"{url}/close", json=payload, headers=seeker_headers)
        assert response.status_code == 200

    assert await reason_for(other_user_headers) is None

    await ask("The helper made me uncomfortable.")
    written = {"remarks": "The helper made me uncomfortable.", "resolution_type": "withdrawn"}
    assert await reason_for(other_user_headers) == written
    assert await reason_for(seeker_headers) == written
    assert await reason_for(helper_headers) is None

    # A case read just before its request was replaced keeps the reason that goes with it.
    await db_session.refresh(case)
    await db_session.refresh(admin)
    db_session.expunge(case)

    # Kept open: the old reason goes, and a new request shows its own.
    kept_open = await client.post(f"{url}/reopen", headers=other_user_headers)
    assert kept_open.status_code == 200
    assert await reason_for(other_user_headers) is None
    await ask("My cousin is helping me now.")
    assert (await reason_for(other_user_headers))["remarks"] == "My cousin is helping me now."
    earlier = await case_service.pending_closure_request(db_session, case, admin)
    assert earlier.remarks == "The helper made me uncomfortable."


@pytest.mark.asyncio
async def test_answer_to_a_request_to_close_that_is_gone_is_refused(
    client: AsyncClient,
    db_session: AsyncSession,
    seeker_headers: dict[str, str],
    other_user_headers: dict[str, str],
):
    """Staff confirm or turn down the request they were shown, never one that came after it."""
    from sqlalchemy import select

    from app.models.user import User as UserModel

    _post, case = await seed_case(db_session, await get_seeker_id(db_session))
    admin = (await db_session.execute(select(UserModel).where(UserModel.phone == "+919000000003"))).scalar_one()
    admin.roles = [*admin.roles, "admin"]
    await db_session.commit()
    url = f"/v1/cases/{case.id}"

    async def ask(remarks: str) -> str:
        payload = {"resolution_type": "resolved", "closure_remarks": remarks}
        assert (await client.post(f"{url}/close", json=payload, headers=seeker_headers)).status_code == 200
        return (await client.get(url, headers=other_user_headers)).json()["closure_requested_at"]

    async def confirm(requested_at: str | None) -> int:
        payload = {
            "resolution_type": "resolved",
            "closure_remarks": "Confirmed by phone.",
            "closure_requested_at": requested_at,
        }
        return (await client.post(f"{url}/close", json=payload, headers=other_user_headers)).status_code

    async def turn_down(requested_at: str | None) -> int:
        payload = {"closure_requested_at": requested_at}
        return (await client.post(f"{url}/reopen", json=payload, headers=other_user_headers)).status_code

    first = await ask("All done, thank you.")
    assert await turn_down(first) == 200
    # Not "active" as before: that's how a page that missed all this can tell something was decided.
    assert (await client.get(url, headers=other_user_headers)).json()["status"] == "reopened"
    # Turned down already: there is nothing left to confirm.
    assert await confirm(first) == 409

    second = await ask("Something went wrong, please close.")
    assert await confirm(first) == 409
    assert await turn_down(first) == 409
    # From a page opened before anyone asked: its reason hasn't been read.
    assert await confirm(None) == 409
    assert await turn_down(None) == 409
    assert (await client.get(url, headers=other_user_headers)).json()["status"] == "closure_requested"

    assert await confirm(second) == 200
    # Closed by now, so "Keep it open" from an old page must not open it again.
    assert await turn_down(second) == 409
    # Nothing is waiting, and none was seen: an ordinary reopen, then an ordinary close.
    assert await turn_down(None) == 200
    assert await confirm(None) == 200


@pytest.mark.asyncio
async def test_no_reason_is_shown_rather_than_another_one(
    client: AsyncClient,
    db_session: AsyncSession,
    seeker_headers: dict[str, str],
    helper_headers: dict[str, str],
    other_user_headers: dict[str, str],
):
    """Not one that isn't surely theirs, nor one that went with their account. Staff can still decide."""
    from sqlalchemy import select

    from app.models.user import User as UserModel
    from app.services import case_service, user_service

    async def member(phone: str) -> UserModel:
        return (await db_session.execute(select(UserModel).where(UserModel.phone == phone))).scalar_one()

    _post, case = await seed_case(db_session, await get_seeker_id(db_session))
    coordinator, admin = await member("+919000000002"), await member("+919000000003")
    admin.roles = [*admin.roles, "admin"]
    asked = datetime(2026, 12, 20, 10, 0, tzinfo=UTC)
    case.owner_id = case.closure_requested_by = coordinator.id
    case.status, case.closure_requested_at = "closure_requested", asked
    url = f"/v1/cases/{case.id}"

    async def shown_after_writing(remarks: str, at: datetime) -> CaseClosure | None:
        db_session.add(
            CaseClosure(
                case_id=case.id, closed_by=coordinator.id, resolution_type="resolved", remarks=remarks, created_at=at
            )
        )
        await db_session.commit()
        return await case_service.pending_closure_request(db_session, case, admin)

    # Before close_case gave both the same time, what they wrote was a moment older. Theirs if it's all they wrote.
    moment = timedelta(milliseconds=8)
    assert (await shown_after_writing("Thank you.", asked - moment)).remarks == "Thank you."
    assert await shown_after_writing("Another one.", asked - 2 * moment) is None
    assert (await shown_after_writing("All done.", asked)).remarks == "All done."

    await user_service.delete_account(db_session, coordinator.id)
    await db_session.commit()
    db_session.expire_all()
    waiting = (await client.get(url, headers=other_user_headers)).json()
    assert waiting["status"] == "closure_requested"
    assert waiting["closure_requested_by"] is None
    assert waiting["closure_request"] is None
    payload = {"closure_requested_at": waiting["closure_requested_at"]}
    assert (await client.post(f"{url}/reopen", json=payload, headers=other_user_headers)).status_code == 200


@pytest.mark.asyncio
@pytest.mark.parametrize("second_does", ["ask to close", "join"])
async def test_what_comes_after_a_request_to_close_waits_for_it(
    engine,
    until_blocked,
    db_session: AsyncSession,
    seeker_headers: dict[str, str],
    helper_headers: dict[str, str],
    second_does: str,
):
    """Two at once: another request can't overwrite the first, and nobody joins a case that's closing."""
    from sqlalchemy import func, select

    from app.core.exceptions import InvalidStateException
    from app.models.user import User as UserModel
    from app.services import case_helper_service, case_service

    seeker_id = await get_seeker_id(db_session)
    helper_id = await db_session.scalar(select(UserModel.id).where(UserModel.phone == "+919000000002"))
    _post, case = await seed_case(db_session, seeker_id)

    async def ask(db: AsyncSession, remarks: str) -> None:
        author = await db.get(UserModel, seeker_id)
        await case_service.close_case(db, case.id, author, "resolved", remarks, None, False)

    async def join(db: AsyncSession) -> None:
        await case_helper_service.offer_help_on_case(db, case.id, await db.get(UserModel, helper_id))

    async with AsyncSession(engine) as first, AsyncSession(engine) as second:
        first_pid, second_pid = [await db.scalar(select(func.pg_backend_pid())) for db in (first, second)]
        await ask(first, "The first one.")
        waiting = asyncio.create_task(join(second) if second_does == "join" else ask(second, "The second one."))
        await until_blocked(second_pid, first_pid)
        await first.commit()
        with pytest.raises(InvalidStateException):
            await waiting


@pytest.mark.asyncio
@pytest.mark.parametrize("first_does", ["close", "reopen"])
async def test_closing_and_reopening_at_once_keep_the_case_and_its_request_together(
    engine, until_blocked, db_session: AsyncSession, seeker_headers: dict[str, str], first_does: str
):
    """Whoever comes second sees what the first one did to the request too, not only to the case."""
    from sqlalchemy import func, select

    from app.models.user import User as UserModel
    from app.services import case_service

    post, case = await seed_case(db_session, await get_seeker_id(db_session))
    admin = await db_session.get(UserModel, post.author_id)
    admin.roles = [*admin.roles, "admin"]
    if first_does == "reopen":
        case.status, post.status = CaseStatus.CLOSED.value, PostStatus.RESOLVED.value
    await db_session.commit()

    async def do(what: str, db: AsyncSession) -> None:
        if what == "close":
            await case_service.close_case(db, case.id, admin, "resolved", "Done.", None, False)
        else:
            await case_service.reopen_case(db, case.id, admin)

    async with AsyncSession(engine) as first, AsyncSession(engine) as second:
        first_pid, second_pid = [await db.scalar(select(func.pg_backend_pid())) for db in (first, second)]
        await do(first_does, first)
        waiting = asyncio.create_task(do("reopen" if first_does == "close" else "close", second))
        await until_blocked(second_pid, first_pid)
        await first.commit()
        await waiting
        await second.commit()

    await db_session.refresh(case)
    await db_session.refresh(post)
    reopened = (CaseStatus.REOPENED.value, PostStatus.ACTIVE.value)
    closed = (CaseStatus.CLOSED.value, PostStatus.RESOLVED.value)
    assert (case.status, post.status) == (reopened if first_does == "close" else closed)


@pytest.mark.asyncio
async def test_an_account_can_be_deleted_while_its_case_is_being_closed(
    engine, until_blocked, db_session: AsyncSession, seeker_headers: dict[str, str], other_user_headers: dict[str, str]
):
    """Both take the request before its case. The other way round, they'd wait for each other until one fails."""
    from sqlalchemy import func, select

    from app.models.case import Case
    from app.models.user import User as UserModel
    from app.services import case_service, user_service

    seeker_id = await get_seeker_id(db_session)
    _post, case = await seed_case(db_session, seeker_id)
    case_id = case.id
    admin = (await db_session.execute(select(UserModel).where(UserModel.phone == "+919000000003"))).scalar_one()
    admin.roles = [*admin.roles, "admin"]
    await db_session.commit()

    async with AsyncSession(engine) as closing, AsyncSession(engine) as deleting:
        closing_pid, deleting_pid = [await db.scalar(select(func.pg_backend_pid())) for db in (closing, deleting)]
        await case_service.get_case_and_post(closing, case_id, lock=True)
        waiting = asyncio.create_task(user_service.delete_account(deleting, seeker_id))
        await until_blocked(deleting_pid, closing_pid)
        await case_service.close_case(closing, case_id, admin, "resolved", "Done.", None, False)
        await closing.commit()
        await waiting
        await deleting.commit()

    assert await db_session.scalar(select(Case.id).where(Case.id == case_id)) is None


async def _is_free(db: AsyncSession, query: Select) -> bool:
    """Whether no other session holds these rows."""
    try:
        await db.execute(query.with_for_update(nowait=True))
    except DBAPIError:
        return False
    finally:
        await db.rollback()
    return True


@pytest.mark.asyncio
@pytest.mark.parametrize("what", ["ask to close", "add a note", "offer help", "become coordinator"])
async def test_nothing_holds_a_case_while_it_waits_for_an_account_being_deleted(
    engine, until_blocked, db_session: AsyncSession, seeker_headers: dict[str, str], other_user_headers, what: str
):
    """Deleting takes the account first and its cases later. The other way round, they'd wait for each other."""
    post, case = await seed_case(db_session, await get_seeker_id(db_session))
    member = (await db_session.execute(select(User).where(User.phone == "+919000000003"))).scalar_one()
    admin = await db_session.get(User, post.author_id)
    admin.roles = [*admin.roles, "admin"]
    if what != "become coordinator":
        case.owner_id = member.id
    await db_session.commit()

    async def save(db: AsyncSession) -> None:
        if what == "ask to close":
            await case_service.close_case(db, case.id, member, "resolved", "Done.", None, False)
        elif what == "add a note":
            await case_service.add_case_note(db, case.id, member, "Called them.", None, None, None)
        elif what == "offer help":
            await case_helper_service.offer_help_on_case(db, case.id, member)
        else:
            await case_service.update_case_owner(db, case.id, admin, member.id)

    async with AsyncSession(engine) as deleting, AsyncSession(engine) as saving, AsyncSession(engine) as other:
        deleting_pid, saving_pid = [await db.scalar(select(func.pg_backend_pid())) for db in (deleting, saving)]
        await deleting.execute(select(User.id).where(User.id == member.id).with_for_update())
        waiting = asyncio.create_task(save(saving))
        await until_blocked(saving_pid, deleting_pid)
        free = await _is_free(other, select(Case.id).join(Post).where(Case.id == case.id))
        await deleting.rollback()
        await waiting
    assert free


@pytest.mark.asyncio
async def test_deleting_an_account_takes_its_cases_in_the_same_order_as_a_block(
    engine, until_blocked, db_session: AsyncSession, seeker_headers: dict[str, str], other_user_headers
):
    """In another order, each could hold a case that the other one waits for."""
    member = (await db_session.execute(select(User).where(User.phone == "+919000000003"))).scalar_one()
    member_id, cases = member.id, []
    # The second one comes first by the id of its post.
    for number in (2, 1):
        post, case = await seed_case(db_session, await get_seeker_id(db_session))
        await db_session.execute(delete(Case).where(Case.id == case.id))
        await db_session.execute(update(Post).where(Post.id == post.id).values(id=UUID(int=number)))
        case = Case(post_id=UUID(int=number), status=CaseStatus.ACTIVE.value, owner_id=member_id)
        db_session.add(case)
        await db_session.commit()
        cases.append(case.id)
    second, first = cases

    async with AsyncSession(engine) as blocking, AsyncSession(engine) as deleting, AsyncSession(engine) as other:
        blocking_pid, deleting_pid = [await db.scalar(select(func.pg_backend_pid())) for db in (blocking, deleting)]
        await blocking.execute(select(Case.id).where(Case.id == first).with_for_update())
        waiting = asyncio.create_task(user_service.delete_account(deleting, member_id))
        await until_blocked(deleting_pid, blocking_pid)
        free = await _is_free(other, select(Case.id).where(Case.id == second))
        await blocking.rollback()
        await waiting
    assert free
