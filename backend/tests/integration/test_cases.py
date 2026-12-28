"""Integration tests for the case lifecycle endpoints."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.case import CaseStatus
from tests.integration.conftest import get_seeker_id, seed_case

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
    seeker_id = await get_seeker_id(db_session)
    post, case = await seed_case(db_session, seeker_id)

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
    seeker_id = await get_seeker_id(db_session)
    _post, case = await seed_case(db_session, seeker_id)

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
    seeker_id = await get_seeker_id(db_session)
    seeded = [(await seed_case(db_session, seeker_id))[1] for _ in range(3)]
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
    seeker_id = await get_seeker_id(db_session)
    post, case = await seed_case(db_session, seeker_id)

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
    seeker_id = await get_seeker_id(db_session)
    _post, case = await seed_case(db_session, seeker_id)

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

    seeker_id = await get_seeker_id(db_session)
    _post, case = await seed_case(db_session, seeker_id)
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
    seeker_id = await get_seeker_id(db_session)
    _post, case = await seed_case(db_session, seeker_id)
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
    seeker_id = await get_seeker_id(db_session)
    _post, case = await seed_case(db_session, seeker_id)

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
    seeker_id = await get_seeker_id(db_session)
    _post, case = await seed_case(db_session, seeker_id)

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

    post, case = await seed_case(db_session, await get_seeker_id(db_session))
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
@pytest.mark.parametrize("change", ["coordinator", "reopen", "join"])
async def test_nothing_is_saved_when_the_reply_cannot_be_made(
    client: AsyncClient,
    db_session: AsyncSession,
    seeker_headers: dict[str, str],
    helper_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
    change: str,
):
    """An error has to mean that the change wasn't made. Otherwise trying again is refused, or done twice."""
    from sqlalchemy import select

    from app.api.v1 import cases as cases_api
    from app.models.case import CaseHelper
    from app.models.user import User as UserModel
    from app.services import push_service

    _post, case = await seed_case(db_session, await get_seeker_id(db_session))
    helper = (await db_session.execute(select(UserModel).where(UserModel.phone == "+919000000002"))).scalar_one()
    helper.roles = [*helper.roles, "admin"]
    helper_id = helper.id
    if change == "reopen":
        case.status, case.owner_id = CaseStatus.CLOSED.value, helper_id
    was, url = (case.status, case.owner_id), f"/v1/cases/{case.id}"
    await db_session.commit()

    async def fail(*_args: object) -> None:
        raise RuntimeError("database gone")

    monkeypatch.setattr(cases_api, "_load_user_map", fail)
    monkeypatch.setattr(push_service, "recipients", fail)
    with pytest.raises(RuntimeError):
        if change == "coordinator":
            await client.patch(url, json={"owner_id": str(helper_id)}, headers=helper_headers)
        else:
            await client.post(f"{url}/{'reopen' if change == 'reopen' else 'helpers'}", headers=helper_headers)

    await db_session.rollback()
    await db_session.refresh(case)
    assert (case.status, case.owner_id) == was
    assert await db_session.scalar(select(CaseHelper.id).where(CaseHelper.case_id == case.id)) is None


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
    seeker_id = await get_seeker_id(db_session)
    _post, case = await seed_case(db_session, seeker_id)

    resp = await client.get(f"/v1/cases/{case.id}", headers=other_user_headers)
    assert resp.status_code == 403
