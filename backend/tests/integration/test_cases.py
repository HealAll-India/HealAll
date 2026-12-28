"""Integration tests for the case lifecycle endpoints."""

import asyncio
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.case import Case, CaseClosure, CaseStatus
from app.models.invite import InviteCode
from app.models.post import Post, PostStatus

# ---------------------------------------------------------------------------
# Shared auth helper
# ---------------------------------------------------------------------------


async def _create_authenticated_user(
    client: AsyncClient,
    db_session: AsyncSession,
    invite_code: str,
    *,
    name: str,
    phone: str,
    email: str,
) -> dict[str, str]:
    """
    Sign up a user, verify phone + email OTPs, then log in.
    Returns headers dict {"Authorization": "Bearer <token>"}.
    """
    from app.services.auth_service import create_otp

    signup_data = {
        "name": name,
        "phone": phone,
        "email": email,
        "city": "Mumbai",
        "age_range": "18-24",
        "invite_code": invite_code,
        "roles": ["helper", "help_seeker"],
    }
    resp = await client.post("/v1/auth/signup", json=signup_data)
    assert resp.status_code == 201, resp.text

    phone_otp, _ = await create_otp(db_session, phone, "signup")
    resp = await client.post(
        "/v1/auth/verify-otp",
        json={"phone_or_email": phone, "otp_code": phone_otp},
    )
    assert resp.status_code == 200, resp.text

    email_otp, _ = await create_otp(db_session, email, "signup")
    resp = await client.post(
        "/v1/auth/verify-otp",
        json={"phone_or_email": email, "otp_code": email_otp},
    )
    assert resp.status_code == 200, resp.text

    login_otp, _ = await create_otp(db_session, phone, "login")
    resp = await client.post(
        "/v1/auth/token",
        json={"phone_or_email": phone, "otp_code": login_otp},
    )
    assert resp.status_code == 200, resp.text
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture
async def invite_code(db_session: AsyncSession) -> InviteCode:
    invite = InviteCode(
        code="CASE-INVITE-001",
        created_by=uuid4(),
        max_uses=10,
        use_count=0,
        expires_at=datetime.now(UTC) + timedelta(days=30),
        revoked=False,
    )
    db_session.add(invite)
    await db_session.commit()
    await db_session.refresh(invite)
    return invite


@pytest.fixture
async def seeker_headers(
    client: AsyncClient,
    db_session: AsyncSession,
    invite_code: InviteCode,
) -> dict[str, str]:
    return await _create_authenticated_user(
        client,
        db_session,
        invite_code.code,
        name="Help Seeker",
        phone="+919000000001",
        email="seeker@example.com",
    )


@pytest.fixture
async def helper_headers(
    client: AsyncClient,
    db_session: AsyncSession,
    invite_code: InviteCode,
) -> dict[str, str]:
    return await _create_authenticated_user(
        client,
        db_session,
        invite_code.code,
        name="Helper User",
        phone="+919000000002",
        email="helper@example.com",
    )


@pytest.fixture
async def other_user_headers(
    client: AsyncClient,
    db_session: AsyncSession,
    invite_code: InviteCode,
) -> dict[str, str]:
    return await _create_authenticated_user(
        client,
        db_session,
        invite_code.code,
        name="Other User",
        phone="+919000000003",
        email="other@example.com",
    )


async def _seed_case(db_session: AsyncSession, author_id) -> tuple[Post, Case]:
    """Create an active post and a linked case owned by author_id."""
    post = Post(
        author_id=author_id,
        title="I need help with mental health support",
        description="Detailed description of the request for help.",
        category="emotional_support",
        urgency="normal",
        city="Mumbai",
        status=PostStatus.ACTIVE.value,
    )
    db_session.add(post)
    await db_session.flush()

    case = Case(
        post_id=post.id,
        status=CaseStatus.ACTIVE.value,
    )
    db_session.add(case)
    await db_session.commit()
    await db_session.refresh(post)
    await db_session.refresh(case)
    return post, case


async def _get_seeker_user_id(db_session: AsyncSession) -> object:
    from sqlalchemy import select

    from app.models.user import User as UserModel

    result = await db_session.execute(select(UserModel).where(UserModel.phone == "+919000000001"))
    return result.scalar_one().id


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_create_case_from_post(
    client: AsyncClient,
    db_session: AsyncSession,
    seeker_headers: dict[str, str],
):
    """A case seeded in the DB is visible and linked to its post."""
    seeker_id = await _get_seeker_user_id(db_session)
    post, case = await _seed_case(db_session, seeker_id)

    resp = await client.get(f"/v1/cases/{case.id}", headers=seeker_headers)
    assert resp.status_code == 200
    data = resp.json()
    assert data["id"] == str(case.id)
    assert data["post"]["id"] == str(post.id)
    assert data["status"] == CaseStatus.ACTIVE.value


@pytest.mark.asyncio
async def test_list_my_cases(
    client: AsyncClient,
    db_session: AsyncSession,
    seeker_headers: dict[str, str],
):
    """GET /v1/cases returns only cases the current user is involved in."""
    seeker_id = await _get_seeker_user_id(db_session)
    _post, case = await _seed_case(db_session, seeker_id)

    resp = await client.get("/v1/cases", headers=seeker_headers)
    assert resp.status_code == 200
    data = resp.json()
    assert "items" in data
    assert data["total"] >= 1
    case_ids = [item["id"] for item in data["items"]]
    assert str(case.id) in case_ids


@pytest.mark.asyncio
async def test_the_whole_list_fits_in_one_answer(
    client: AsyncClient,
    db_session: AsyncSession,
    seeker_headers: dict[str, str],
):
    """The website asks for one longer list, as pages shift when a case gets activity."""
    seeker_id = await _get_seeker_user_id(db_session)
    seeded = [(await _seed_case(db_session, seeker_id))[1] for _ in range(3)]
    older = seeded[0]
    older.updated_at = datetime.now(UTC) + timedelta(minutes=1)
    await db_session.commit()

    resp = await client.get("/v1/cases?per_page=500", headers=seeker_headers)
    assert resp.status_code == 200
    ids = [item["id"] for item in resp.json()["items"]]
    assert ids[0] == str(older.id)
    assert sorted(ids) == sorted(str(case.id) for case in seeded)
    assert resp.json()["has_next"] is False
    assert (await client.get("/v1/cases?per_page=2", headers=seeker_headers)).json()["has_next"] is True
    assert (await client.get("/v1/cases?per_page=501", headers=seeker_headers)).status_code == 422


@pytest.mark.asyncio
async def test_get_case_by_id(
    client: AsyncClient,
    db_session: AsyncSession,
    seeker_headers: dict[str, str],
):
    """GET /v1/cases/{id} returns full case detail for authorised user."""
    seeker_id = await _get_seeker_user_id(db_session)
    post, case = await _seed_case(db_session, seeker_id)

    resp = await client.get(f"/v1/cases/{case.id}", headers=seeker_headers)
    assert resp.status_code == 200
    data = resp.json()
    assert data["id"] == str(case.id)
    assert data["post"]["title"] == post.title
    assert data["post"]["author_id"] == str(seeker_id)
    assert data["helper_count"] == 0
    assert data["owner"] is None


@pytest.mark.asyncio
async def test_add_case_helper(
    client: AsyncClient,
    db_session: AsyncSession,
    seeker_headers: dict[str, str],
    helper_headers: dict[str, str],
):
    """POST /v1/cases/{id}/helpers adds the current user as an active helper."""
    seeker_id = await _get_seeker_user_id(db_session)
    _post, case = await _seed_case(db_session, seeker_id)

    resp = await client.post(f"/v1/cases/{case.id}/helpers", headers=helper_headers)
    assert resp.status_code == 201
    data = resp.json()
    assert data["case_id"] == str(case.id)
    assert data["status"] == "active"

    # Helper count should now be 1
    detail = await client.get(f"/v1/cases/{case.id}", headers=helper_headers)
    assert detail.status_code == 200
    assert detail.json()["helper_count"] == 1


@pytest.mark.asyncio
async def test_viewer_is_helper_follows_the_viewer(
    client: AsyncClient,
    db_session: AsyncSession,
    seeker_headers: dict[str, str],
    helper_headers: dict[str, str],
):
    """Only the member who is helping right now is told so, in the list and the detail."""
    from sqlalchemy import select

    from app.models.user import User as UserModel

    seeker_id = await _get_seeker_user_id(db_session)
    _post, case = await _seed_case(db_session, seeker_id)
    url = f"/v1/cases/{case.id}"

    async def seen_by(headers: dict[str, str]) -> tuple[bool, bool]:
        detail = await client.get(url, headers=headers)
        listing = await client.get("/v1/cases", headers=headers)
        assert detail.status_code == listing.status_code == 200
        row = next(item for item in listing.json()["items"] if item["id"] == str(case.id))
        return detail.json()["viewer_is_helper"], row["viewer_is_helper"]

    assert await seen_by(seeker_headers) == (False, False)

    joined = await client.post(f"{url}/helpers", headers=helper_headers)
    assert joined.status_code == 201
    assert await seen_by(helper_headers) == (True, True)
    # Someone else helping doesn't make the author a helper.
    assert await seen_by(seeker_headers) == (False, False)

    # After leaving, an admin (who can still open the case) is no longer a helper.
    result = await db_session.execute(select(UserModel).where(UserModel.phone == "+919000000002"))
    helper = result.scalar_one()
    helper.roles = [*helper.roles, "admin"]
    await db_session.commit()
    await db_session.refresh(case)
    before = case.updated_at
    left = await client.delete(f"{url}/helpers/{helper.id}", headers=helper_headers)
    assert left.status_code == 200
    # The list sorts by this, so leaving brings the case up, as joining does.
    await db_session.refresh(case)
    assert case.updated_at > before
    assert await seen_by(helper_headers) == (False, False)


@pytest.mark.asyncio
async def test_add_case_note(
    client: AsyncClient,
    db_session: AsyncSession,
    seeker_headers: dict[str, str],
):
    """POST /v1/cases/{id}/notes adds a note for a case team member."""
    seeker_id = await _get_seeker_user_id(db_session)
    _post, case = await _seed_case(db_session, seeker_id)
    before = case.updated_at

    payload = {
        "body": "First progress note for this case.",
        "support_type": "emotional",
        "hours_contributed": 1.5,
    }
    resp = await client.post(f"/v1/cases/{case.id}/notes", json=payload, headers=seeker_headers)
    assert resp.status_code == 201
    data = resp.json()
    assert data["body"] == payload["body"]
    assert data["support_type"] == "emotional"
    assert data["hours_contributed"] == 1.5
    assert data["case_id"] == str(case.id)
    assert "author" in data
    # The list sorts by this, so a new note brings the case up.
    await db_session.refresh(case)
    assert case.updated_at > before


@pytest.mark.asyncio
async def test_list_case_notes(
    client: AsyncClient,
    db_session: AsyncSession,
    seeker_headers: dict[str, str],
):
    """GET /v1/cases/{id}/notes returns all notes for a team member."""
    seeker_id = await _get_seeker_user_id(db_session)
    _post, case = await _seed_case(db_session, seeker_id)

    # Add two notes
    for i in range(2):
        await client.post(
            f"/v1/cases/{case.id}/notes",
            json={"body": f"Note number {i + 1} for the case."},
            headers=seeker_headers,
        )

    resp = await client.get(f"/v1/cases/{case.id}/notes", headers=seeker_headers)
    assert resp.status_code == 200
    notes = resp.json()
    assert isinstance(notes, list)
    assert len(notes) == 2


@pytest.mark.asyncio
async def test_update_case_status(
    client: AsyncClient,
    db_session: AsyncSession,
    seeker_headers: dict[str, str],
):
    """POST /v1/cases/{id}/close transitions status when requester is post author."""
    seeker_id = await _get_seeker_user_id(db_session)
    _post, case = await _seed_case(db_session, seeker_id)

    payload = {
        "resolution_type": "resolved",
        "closure_remarks": "The issue has been fully resolved.",
        "impact_consent": False,
    }
    resp = await client.post(f"/v1/cases/{case.id}/close", json=payload, headers=seeker_headers)
    assert resp.status_code == 200
    data = resp.json()
    # Post author is not a verifier so this becomes a closure request
    assert data["case_id"] == str(case.id)
    assert data["resolution_type"] == "resolved"

    # Confirm the case status updated
    detail = await client.get(f"/v1/cases/{case.id}", headers=seeker_headers)
    assert detail.json()["status"] == CaseStatus.CLOSURE_REQUESTED.value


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

    _post, case = await _seed_case(db_session, await _get_seeker_user_id(db_session))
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

    _post, case = await _seed_case(db_session, await _get_seeker_user_id(db_session))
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

    _post, case = await _seed_case(db_session, await _get_seeker_user_id(db_session))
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
    from app.services import case_service

    seeker_id = await _get_seeker_user_id(db_session)
    helper_id = await db_session.scalar(select(UserModel.id).where(UserModel.phone == "+919000000002"))
    _post, case = await _seed_case(db_session, seeker_id)

    async def ask(db: AsyncSession, remarks: str) -> None:
        author = await db.get(UserModel, seeker_id)
        await case_service.close_case(db, case.id, author, "resolved", remarks, None, False)

    async def join(db: AsyncSession) -> None:
        await case_service.offer_help_on_case(db, case.id, await db.get(UserModel, helper_id))

    async with AsyncSession(engine) as first, AsyncSession(engine) as second:
        first_pid, second_pid = [await db.scalar(select(func.pg_backend_pid())) for db in (first, second)]
        await ask(first, "The first one.")
        waiting = asyncio.create_task(join(second) if second_does == "join" else ask(second, "The second one."))
        await until_blocked(second_pid, first_pid)
        await first.commit()
        with pytest.raises(InvalidStateException):
            await waiting


@pytest.mark.asyncio
async def test_verifier_who_decided_twice_can_open_the_case(
    client: AsyncClient,
    db_session: AsyncSession,
    seeker_headers: dict[str, str],
    other_user_headers: dict[str, str],
):
    """Asking for more info and then approving leaves two decisions by the same verifier."""
    from sqlalchemy import select

    from app.models.user import User as UserModel
    from app.models.verification import Verification, VerificationDecision

    post, case = await _seed_case(db_session, await _get_seeker_user_id(db_session))
    verifier = (await db_session.execute(select(UserModel).where(UserModel.phone == "+919000000003"))).scalar_one()
    verifier.roles = [*verifier.roles, "case_verifier"]
    for decision in (VerificationDecision.NEEDS_INFO, VerificationDecision.VERIFIED):
        db_session.add(
            Verification(post_id=post.id, verifier_id=verifier.id, decision=decision.value, remarks="Called")
        )
    await db_session.commit()

    for path in ("", "/notes"):
        response = await client.get(f"/v1/cases/{case.id}{path}", headers=other_user_headers)
        assert response.status_code == 200, response.text


@pytest.mark.asyncio
async def test_case_not_found(
    client: AsyncClient,
    seeker_headers: dict[str, str],
):
    """GET /v1/cases/<non-existent-id> returns 404."""
    fake_id = uuid4()
    resp = await client.get(f"/v1/cases/{fake_id}", headers=seeker_headers)
    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_case_unauthorized(
    client: AsyncClient,
    db_session: AsyncSession,
    seeker_headers: dict[str, str],
    other_user_headers: dict[str, str],
):
    """A user with no involvement in a case cannot access it (403)."""
    seeker_id = await _get_seeker_user_id(db_session)
    _post, case = await _seed_case(db_session, seeker_id)

    resp = await client.get(f"/v1/cases/{case.id}", headers=other_user_headers)
    assert resp.status_code == 403
