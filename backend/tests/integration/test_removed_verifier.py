"""Someone who checked a request and has since lost their verifier role no longer gets into its case."""

from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import UserRole
from app.core.security import create_access_token
from app.models.case import CaseHelper, CaseHelperStatus
from app.models.user import User
from app.models.verification import Verification, VerificationDecision
from tests.integration.conftest import seed_case

MEMBER = [UserRole.HELPER.value, UserRole.HELP_SEEKER.value]


def _headers(user: User) -> dict[str, str]:
    token = create_access_token(subject=str(user.id), roles=user.roles, verification_level=user.verification_level)
    return {"Authorization": f"Bearer {token}"}


async def _user(db: AsyncSession, name: str, roles: list[str]) -> User:
    user = User(
        name=name,
        phone=f"+9198{uuid4().int % 10**8:08d}",
        email=f"{uuid4().hex[:10]}@example.com",
        city="Pune",
        age_range="25-34",
        roles=roles,
        verification_level=1,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


async def _checked_case(db: AsyncSession, *, verifier_roles: list[str], link: str | None = None):
    """A case whose request ``checker`` verified, then gave ``checker`` the roles given."""
    asker = await _user(db, "Asker", MEMBER)
    checker = await _user(db, "Checker", [*MEMBER, UserRole.CASE_VERIFIER.value])
    post, case = await seed_case(db, checker.id if link == "asker" else asker.id)
    db.add(
        Verification(
            post_id=post.id, verifier_id=checker.id, decision=VerificationDecision.VERIFIED.value, remarks="Called"
        )
    )
    if link == "coordinator":
        case.owner_id = checker.id
    if link == "helper":
        db.add(CaseHelper(case_id=case.id, user_id=checker.id, status=CaseHelperStatus.ACTIVE.value))
    checker.roles = verifier_roles
    await db.commit()
    return checker, case


async def _listed(client: AsyncClient, user: User, case_id) -> bool:
    response = await client.get("/v1/cases", params={"per_page": 50}, headers=_headers(user))
    assert response.status_code == 200, response.text
    return str(case_id) in {item["id"] for item in response.json()["items"]}


@pytest.mark.asyncio
async def test_removed_verifier_is_refused_the_case_its_notes_and_the_list(
    client: AsyncClient, db_session: AsyncSession
):
    checker, case = await _checked_case(db_session, verifier_roles=MEMBER)

    for path in ("", "/notes"):
        response = await client.get(f"/v1/cases/{case.id}{path}", headers=_headers(checker))
        assert response.status_code == 403, (path, response.text)
    note = await client.post(f"/v1/cases/{case.id}/notes", json={"body": "Still here"}, headers=_headers(checker))
    assert note.status_code == 403, note.text
    assert not await _listed(client, checker, case.id)


@pytest.mark.asyncio
async def test_current_verifier_who_checked_it_still_gets_in(client: AsyncClient, db_session: AsyncSession):
    checker, case = await _checked_case(db_session, verifier_roles=[*MEMBER, UserRole.CASE_VERIFIER.value])

    for path in ("", "/notes"):
        response = await client.get(f"/v1/cases/{case.id}{path}", headers=_headers(checker))
        assert response.status_code == 200, (path, response.text)
    assert await _listed(client, checker, case.id)


@pytest.mark.asyncio
@pytest.mark.parametrize("link", ["asker", "helper", "coordinator"])
async def test_removed_verifier_with_another_reason_to_be_there_still_gets_in(
    client: AsyncClient, db_session: AsyncSession, link: str
):
    checker, case = await _checked_case(db_session, verifier_roles=MEMBER, link=link)

    for path in ("", "/notes"):
        response = await client.get(f"/v1/cases/{case.id}{path}", headers=_headers(checker))
        assert response.status_code == 200, (link, path, response.text)
    assert await _listed(client, checker, case.id)


@pytest.mark.asyncio
async def test_admin_who_checked_it_and_is_now_only_a_moderator_is_refused(
    client: AsyncClient, db_session: AsyncSession
):
    checker, case = await _checked_case(db_session, verifier_roles=[*MEMBER, UserRole.MODERATOR.value])
    response = await client.get(f"/v1/cases/{case.id}", headers=_headers(checker))
    assert response.status_code == 403, response.text
    assert not await _listed(client, checker, case.id)
