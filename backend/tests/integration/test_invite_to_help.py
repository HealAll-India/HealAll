"""Without an invite code a member can look around and ask for help, and nothing else."""

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import UserRole, VerificationLevel
from app.models.case import Case
from app.models.comment import Comment
from app.models.invite import InviteCode
from app.models.message import Conversation, DMConsentRequest, DMConsentStatus
from app.models.post import Post, PostStatus
from app.models.privacy import UserPrivacySettings
from app.models.user import User
from app.services import member_list_service, signup_service
from tests.integration.test_address_access import _auth, _live_case, _user

REQUEST = {
    "title": "Groceries for a week",
    "description": "I can't leave the house for a week and need groceries.",
    "category": "on_ground",
    "urgency": "normal",
    "city": "Pune",
    "address": "Near the clock tower",
    "pincode": "411001",
}


async def _post(db: AsyncSession, author: User, status: PostStatus) -> Post:
    post = Post(author_id=author.id, status=status.value, **REQUEST)
    db.add(post)
    await db.commit()
    return post


@pytest.fixture
async def people(db_session: AsyncSession) -> tuple[Case, User, User]:
    """An open case, its author, and a member who joined without a code."""
    author = await _user(db_session, "0201", UserRole.HELP_SEEKER.value)
    case = await _live_case(db_session, author, await _user(db_session, "0202", UserRole.CASE_VERIFIER.value))
    newcomer = await _user(db_session, "0203")
    newcomer.joined_without_invite = True
    author.verification_level = newcomer.verification_level = VerificationLevel.PHONE_EMAIL_VERIFIED.value
    await db_session.commit()
    return case, author, newcomer


async def _code(db: AsyncSession, uses: int = 1, days: int = 1) -> str:
    code = f"HEAL-{uuid4().hex[:8].upper()}"
    db.add(
        InviteCode(code=code, created_by=uuid4(), max_uses=uses, expires_at=datetime.now(UTC) + timedelta(days=days))
    )
    await db.commit()
    return code


async def _needs_invite(client: AsyncClient, case: Case, user: User) -> tuple[bool, bool]:
    """What the post and the profile each tell the member."""
    post = await client.get(f"/v1/posts/{case.post_id}", headers=_auth(user))
    me = await client.get("/v1/users/me", headers=_auth(user))
    return post.json()["case"]["needs_invite"], me.json()["needs_invite"]


async def test_helping_waits_for_a_code(client: AsyncClient, db_session: AsyncSession, people):
    case, author, newcomer = people
    url = f"/v1/cases/{case.id}/helpers"
    assert await _needs_invite(client, case, newcomer) == (True, True)
    refused = await client.post(url, headers=_auth(newcomer))
    assert refused.status_code == 403
    assert "invite code" in refused.json()["error"]["message"]
    assert (await client.get(url, headers=_auth(author))).json() == []

    added = await client.post(
        "/v1/users/me/invite", json={"invite_code": f" {(await _code(db_session)).lower()} "}, headers=_auth(newcomer)
    )
    assert added.status_code == 204, added.text
    assert await _needs_invite(client, case, newcomer) == (False, False)
    assert (await client.post(url, headers=_auth(newcomer))).status_code == 201


async def test_without_a_code_you_can_only_look(client: AsyncClient, db_session: AsyncSession, people):
    case, author, newcomer = people
    head = _auth(newcomer)
    feed = await client.get("/v1/feed?city=Pune", headers=head)
    assert [item["id"] for item in feed.json()["items"]] == [str(case.post_id)]
    assert (await client.get(f"/v1/posts/{case.post_id}/comments", headers=head)).status_code == 200

    waiting = await _post(db_session, author, PostStatus.SUBMITTED)
    chat = {"to_user_id": str(author.id), "post_id": str(case.post_id)}
    writes = [
        (f"/v1/posts/{case.post_id}/comments", {"body": "The clinic is open today"}),
        ("/v1/messages/request-consent", chat),
        ("/v1/messages/request-consent", {"to_user_id": str(author.id)}),
        (f"/v1/cases/{case.id}/helpers", None),
        (f"/v1/community-verification/{waiting.id}/vote", {"decision": "approve"}),
    ]
    for url, body in writes:
        resp = await client.post(url, json=body, headers=head)
        assert (resp.status_code, resp.json()["error"]["message"]) == (403, signup_service.NEEDS_INVITE), url
    assert (await client.get("/v1/community-verification/queue", headers=head)).status_code == 403
    # Keeping people safe never waits for a code.
    report = {"target_type": "post", "target_id": str(case.post_id), "reason": "spam"}
    assert (await client.post("/v1/reports", json=report, headers=head)).status_code == 201
    assert (await client.post(f"/v1/users/{author.id}/block", headers=head)).status_code == 201


async def test_one_request_at_a_time_without_a_code(client: AsyncClient, db_session: AsyncSession, people):
    _case, author, newcomer = people
    head = _auth(newcomer)
    first = await client.post("/v1/posts", json=REQUEST, headers=head)
    assert first.status_code == 201, first.text
    for status in (PostStatus.DRAFT, PostStatus.SUBMITTED, PostStatus.NEEDS_INFO, PostStatus.ACTIVE):
        post = await db_session.get(Post, UUID(first.json()["id"]))
        post.status = status.value
        await db_session.commit()
        again = await client.post("/v1/posts", json=REQUEST, headers=head)
        assert (again.status_code, again.json()["error"]["message"]) == (403, signup_service.ONE_AT_A_TIME)
    post.status = PostStatus.RESOLVED.value
    await db_session.commit()
    second = await client.post("/v1/posts", json=REQUEST, headers=head)
    assert second.status_code == 201
    assert (await client.delete(f"/v1/posts/{second.json()['id']}", headers=head)).status_code == 204
    assert (await client.post("/v1/posts", json=REQUEST, headers=head)).status_code == 201
    for _ in range(2):  # Members with an invite have no such limit.
        assert (await client.post("/v1/posts", json=REQUEST, headers=_auth(author))).status_code == 201


async def test_only_the_team_checks_a_request_without_a_code(client: AsyncClient, db_session: AsyncSession, people):
    _case, author, newcomer = people
    verifier = await _user(db_session, "0206", UserRole.CASE_VERIFIER.value)
    await db_session.commit()
    post_id = (await client.post("/v1/posts", json=REQUEST, headers=_auth(newcomer))).json()["id"]
    assert (await client.post(f"/v1/posts/{post_id}/submit", headers=_auth(newcomer))).status_code == 200

    queue = await client.get("/v1/community-verification/queue", headers=_auth(author))
    assert queue.json()["total"] == 0
    vote = {"decision": "approve"}
    refused = await client.post(f"/v1/community-verification/{post_id}/vote", json=vote, headers=_auth(author))
    assert refused.status_code == 403
    assert (await client.get(f"/v1/posts/{post_id}", headers=_auth(author))).status_code == 404

    team = await client.get("/v1/verification/queue", headers=_auth(verifier))
    assert [item["post_id"] for item in team.json()["items"]] == [post_id]
    approved = await client.post(
        f"/v1/verification/{post_id}/verify", json={"remarks": "Called them, it is real."}, headers=_auth(verifier)
    )
    assert approved.status_code == 200, approved.text
    assert (await client.get(f"/v1/posts/{post_id}", headers=_auth(author))).status_code == 200


async def test_they_can_answer_people_about_their_own_request(client: AsyncClient, db_session: AsyncSession, people):
    _case, helper, newcomer = people
    verifier = await _user(db_session, "0207", UserRole.CASE_VERIFIER.value)
    mine = await _live_case(db_session, newcomer, verifier)
    await db_session.commit()
    head, post_id = _auth(newcomer), str(mine.post_id)

    assert (
        await client.post(f"/v1/posts/{post_id}/comments", json={"body": "Thank you"}, headers=head)
    ).status_code == 201

    async def asks_to_chat(about: str | None) -> str:
        body = {"to_user_id": str(newcomer.id), "post_id": about}
        return (await client.post("/v1/messages/request-consent", json=body, headers=_auth(helper))).json()["id"]

    chat = await client.post(f"/v1/messages/consent/{await asks_to_chat(post_id)}/accept", headers=head)
    assert chat.status_code == 200, chat.text
    url = f"/v1/messages/conversations/{chat.json()['id']}"
    assert (await client.post(url, json={"body": "Can you come at 5?"}, headers=head)).status_code == 201
    # A chat about anything else waits for a code.
    other = await client.post(f"/v1/messages/consent/{await asks_to_chat(None)}/accept", headers=head)
    assert other.status_code == 403

    assert (await client.post(f"/v1/cases/{mine.id}/helpers", headers=_auth(helper))).status_code == 201
    accepted = await client.post(f"/v1/cases/{mine.id}/helpers/{helper.id}/accept", headers=head)
    assert accepted.status_code == 200, accepted.text
    assert (
        await client.post(f"/v1/cases/{mine.id}/notes", json={"body": "Gate is open"}, headers=head)
    ).status_code == 201


async def test_an_old_chat_about_something_else_is_read_only(client: AsyncClient, db_session: AsyncSession, people):
    case, author, newcomer = people
    consent = DMConsentRequest(
        from_user_id=newcomer.id, to_user_id=author.id, post_id=case.post_id, status=DMConsentStatus.ACCEPTED.value
    )
    db_session.add(consent)
    await db_session.flush()
    chat = Conversation(consent_id=consent.id, user_a=newcomer.id, user_b=author.id)
    db_session.add(chat)
    await db_session.commit()
    url = f"/v1/messages/conversations/{chat.id}"
    assert (await client.get(url, headers=_auth(newcomer))).status_code == 200
    assert (await client.post(url, json={"body": "Hi"}, headers=_auth(newcomer))).status_code == 403
    assert (await client.post(url, json={"body": "Hi"}, headers=_auth(author))).status_code == 201


async def test_a_code_that_cannot_be_used_changes_nothing(client: AsyncClient, db_session: AsyncSession, people):
    case, _author, newcomer = people
    for code in ("HEAL-NOTREAL", await _code(db_session, days=-1), await _code(db_session, uses=0)):
        resp = await client.post("/v1/users/me/invite", json={"invite_code": code}, headers=_auth(newcomer))
        assert resp.status_code in (404, 410), resp.text
    assert await _needs_invite(client, case, newcomer) == (True, True)


async def test_members_with_an_invite_keep_their_codes(client: AsyncClient, db_session: AsyncSession, people):
    case, author, _newcomer = people
    code = await _code(db_session)
    resp = await client.post("/v1/users/me/invite", json={"invite_code": code}, headers=_auth(author))
    assert resp.status_code == 409
    invited = await _user(db_session, "0204")
    await db_session.commit()
    assert (await client.post(f"/v1/cases/{case.id}/helpers", headers=_auth(invited))).status_code == 201


async def test_a_coordinator_needs_an_invite_too(client: AsyncClient, db_session: AsyncSession, people):
    case, _author, newcomer = people
    admin = await _user(db_session, "0205", UserRole.ADMIN.value)
    await db_session.commit()
    url, body = f"/v1/cases/{case.id}", {"owner_id": str(newcomer.id)}
    assert (await client.patch(url, json=body, headers=_auth(admin))).status_code == 403
    newcomer.joined_without_invite = False
    await db_session.commit()
    assert (await client.patch(url, json=body, headers=_auth(admin))).status_code == 200


async def test_without_a_code_you_see_first_names_only(client: AsyncClient, db_session: AsyncSession, people):
    case, author, newcomer = people
    author.name, newcomer.name = "Meera Iyer", "Asha Rao"
    db_session.add(UserPrivacySettings(user_id=author.id, show_email=True, show_phone=True))
    db_session.add(Comment(post_id=case.post_id, author_id=author.id, body="Any time on Monday"))
    member = await _user(db_session, "0208")
    mine = await _live_case(db_session, newcomer, await _user(db_session, "0209", UserRole.CASE_VERIFIER.value))
    db_session.add(Comment(post_id=mine.post_id, author_id=newcomer.id, body="Thank you"))
    await db_session.commit()
    chat = {"to_user_id": str(newcomer.id), "post_id": str(mine.post_id)}
    asked = (await client.post("/v1/messages/request-consent", json=chat, headers=_auth(author))).json()["id"]
    assert (await client.post(f"/v1/cases/{mine.id}/helpers", headers=_auth(author))).status_code == 201

    async def read(path: str, user: User):
        resp = await client.get(path, headers=_auth(user))
        assert resp.status_code == 200, resp.text
        return resp.json()

    async def names(user: User) -> list[str]:
        return [
            next(p for p in (await read("/v1/feed", user))["items"] if p["id"] == str(case.post_id))["author"]["name"],
            (await read(f"/v1/posts/{case.post_id}", user))["author"]["name"],
            (await read(f"/v1/posts/{case.post_id}/comments", user))[0]["author"]["name"],
            (await read(f"/v1/users/{author.id}", user))["name"],
        ]

    assert await names(newcomer) == ["Meera"] * 4
    assert await names(member) == ["Meera Iyer"] * 4
    profile = await read(f"/v1/users/{author.id}", newcomer)
    assert (profile["email"], profile["phone"]) == (None, None)
    assert (await read(f"/v1/users/{author.id}", member))["email"] == author.email

    assert (await read("/v1/messages/requests", newcomer))[0]["from_member"]["name"] == "Meera"
    assert (await read(f"/v1/cases/{mine.id}/helpers", newcomer))[0]["member"]["name"] == "Meera"
    opened = await client.post(f"/v1/messages/consent/{asked}/accept", headers=_auth(newcomer))
    assert (await read("/v1/messages/conversations", newcomer))[0]["other_member"]["name"] == "Meera"
    thread = await read(f"/v1/messages/conversations/{opened.json()['id']}", newcomer)
    assert thread["conversation"]["other_member"]["name"] == "Meera"
    # Their own name stays whole.
    assert (await read(f"/v1/posts/{mine.post_id}", newcomer))["author"]["name"] == "Asha Rao"
    assert (await read(f"/v1/posts/{mine.post_id}/comments", newcomer))[0]["author"]["name"] == "Asha Rao"


async def test_the_members_list_waits_for_a_code(
    client: AsyncClient, db_session: AsyncSession, people, monkeypatch: pytest.MonkeyPatch
):
    _case, author, newcomer = people
    monkeypatch.setattr(member_list_service, "LIST_IS_OPEN", True)
    member_list_service.forget()
    assert (await client.get("/v1/members", headers=_auth(author))).status_code == 200
    assert (await client.get("/v1/members", headers=_auth(newcomer))).status_code == 403
    code = {"invite_code": await _code(db_session)}
    assert (await client.post("/v1/users/me/invite", json=code, headers=_auth(newcomer))).status_code == 204
    assert (await client.get("/v1/members", headers=_auth(newcomer))).status_code == 200


async def test_they_can_start_a_chat_with_a_helper_they_accepted(client: AsyncClient, db_session: AsyncSession, people):
    _case, helper, newcomer = people
    mine = await _live_case(db_session, newcomer, await _user(db_session, "0210", UserRole.CASE_VERIFIER.value))
    await db_session.commit()
    url, head = f"/v1/cases/{mine.id}/helpers", _auth(newcomer)
    chat = {"to_user_id": str(helper.id), "post_id": str(mine.post_id)}

    assert (await client.post(url, headers=_auth(helper))).status_code == 201
    assert (await client.post("/v1/messages/request-consent", json=chat, headers=head)).status_code == 403
    assert (await client.post(f"{url}/{helper.id}/accept", headers=head)).status_code == 200
    about_nothing = {"to_user_id": str(helper.id)}
    assert (await client.post("/v1/messages/request-consent", json=about_nothing, headers=head)).status_code == 403
    asked = await client.post("/v1/messages/request-consent", json=chat, headers=head)
    assert asked.status_code == 201, asked.text
