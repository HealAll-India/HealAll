"""ID verification end to end, with made-up people, IDs and pictures."""

import base64
from collections.abc import Awaitable, Callable
from uuid import UUID, uuid4

import pytest
from botocore.exceptions import ClientError, EndpointConnectionError
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.constants import UserRole
from app.core.security import create_access_token
from app.models.identity import IdentityCheck, IdentityFileOpen
from app.models.user import User
from app.services import aadhaar_qr, auth_service, upload_service
from app.services.identity_service import CONSENT_VERSION
from tests.aadhaar_samples import TEST_KEY, make_qr

JPEG = b"\xff\xd8\xff\xe0" + b"made-up picture" * 20 + b"\xff\xd9"
CONSENT = {"consent": True, "consent_version": CONSENT_VERSION}
OTHER_ID = {
    **CONSENT,
    "id_type": "voter_id",
    "number_covered": True,
    "image_base64": base64.b64encode(JPEG).decode(),
}
MakeUser = Callable[..., Awaitable[User]]


class FakeS3:
    """The identity bucket as a dict. ``down`` makes every call fail."""

    def __init__(self) -> None:
        self.files: dict[str, bytes] = {}
        self.down = False

    def _check(self) -> None:
        if self.down:
            raise EndpointConnectionError(endpoint_url="https://s3.example")

    def put_object(self, Bucket: str, Key: str, Body: bytes, ContentType: str) -> None:  # noqa: N803
        self._check()
        assert Bucket == get_settings().S3_BUCKET_IDENTITY
        assert ContentType == "image/jpeg"
        self.files[Key] = Body

    def get_object(self, Bucket: str, Key: str) -> dict[str, object]:  # noqa: N803
        self._check()
        if Key not in self.files:
            raise ClientError({"Error": {"Code": "NoSuchKey"}}, "GetObject")
        import io

        return {"Body": io.BytesIO(self.files[Key])}

    def delete_object(self, Bucket: str, Key: str) -> None:  # noqa: N803
        self._check()
        self.files.pop(Key, None)


@pytest.fixture(autouse=True)
def s3(monkeypatch: pytest.MonkeyPatch) -> FakeS3:
    fake = FakeS3()
    monkeypatch.setattr(upload_service, "_s3_client", lambda: fake)
    monkeypatch.setattr(get_settings(), "ID_VERIFICATION_ENABLED", True)
    monkeypatch.setattr(aadhaar_qr, "public_keys", lambda: (TEST_KEY.public_key(),))
    return fake


@pytest.fixture
def make_user(db_session: AsyncSession) -> MakeUser:
    async def make(name: str = "Asha Rao", level: int = 1, roles: tuple[UserRole, ...] = (UserRole.HELPER,)) -> User:
        tag = uuid4().hex[:10]
        user = User(
            name=name,
            phone=f"+91{int(tag, 16) % 10**10:010d}",
            email=f"{tag}@example.com",
            city="Delhi",
            age_range="25-34",
            roles=[role.value for role in roles],
            verification_level=level,
        )
        db_session.add(user)
        await db_session.commit()
        return user

    return make


def auth(user: User) -> dict[str, str]:
    token = create_access_token(
        subject=str(user.id), roles=user.roles, verification_level=user.verification_level, session_id=str(uuid4())
    )
    return {"Authorization": f"Bearer {token}"}


async def level(db: AsyncSession, user: User) -> int:
    await db.refresh(user)
    return user.verification_level


async def send_qr(client: AsyncClient, user: User, **qr: object):
    return await client.post("/v1/identity/aadhaar", json={**CONSENT, "qr_data": make_qr(**qr)}, headers=auth(user))


async def queue_other_id(client: AsyncClient, user: User) -> None:
    resp = await client.post("/v1/identity/other-id", json=OTHER_ID, headers=auth(user))
    assert resp.status_code == 200, resp.text


async def only_check(db: AsyncSession) -> IdentityCheck:
    return (await db.execute(select(IdentityCheck).execution_options(populate_existing=True))).scalar_one()


# Off by default --------------------------------------------------------------


def test_the_switch_is_off_by_default() -> None:
    from app.core.config import Settings

    assert Settings.model_fields["ID_VERIFICATION_ENABLED"].default is False


async def test_nothing_can_be_sent_while_off(client, make_user, monkeypatch):
    monkeypatch.setattr(get_settings(), "ID_VERIFICATION_ENABLED", False)
    admin = await make_user(roles=(UserRole.ADMIN,))
    assert (await client.get("/v1/identity", headers=auth(admin))).json()["enabled"] is False
    assert (await send_qr(client, admin)).status_code == 404
    assert (await client.post("/v1/identity/other-id", json=OTHER_ID, headers=auth(admin))).status_code == 404
    assert (await client.get("/v1/admin/identity", headers=auth(admin))).status_code == 404


async def test_aadhaar_is_unavailable_without_uidais_certificates(client, make_user, monkeypatch):
    monkeypatch.setattr(aadhaar_qr, "public_keys", lambda: ())
    user = await make_user()
    body = (await client.get("/v1/identity", headers=auth(user))).json()
    assert (body["enabled"], body["aadhaar_available"]) == (True, False)
    assert (await send_qr(client, user)).status_code == 404


async def test_the_old_upload_that_took_whole_id_copies_is_gone(client, make_user):
    body = {"file_name": "a.pdf", "content_type": "application/pdf", "size_bytes": 2048}
    resp = await client.post("/v1/uploads/identity-document", json=body, headers=auth(await make_user()))
    assert resp.status_code == 404


# Aadhaar ----------------------------------------------------------------------


async def test_a_signed_qr_verifies_at_once_and_only_the_result_is_kept(client, db_session, make_user, s3):
    user = await make_user()
    resp = await send_qr(client, user)
    assert resp.status_code == 200, resp.text
    assert (resp.json()["status"], resp.json()["last4"]) == ("approved", "1234")
    assert await level(db_session, user) == 2

    check = await only_check(db_session)
    kept = {column.name: getattr(check, column.name) for column in IdentityCheck.__table__.columns}
    empty = {"object_key", "reject_reason", "decided_by"}
    assert {name for name, value in kept.items() if value is None} == empty
    assert set(kept) - empty == {
        "id", "user_id", "id_type", "status", "last4", "consent_version", "consented_at", "decided_at"
    }  # fmt: skip
    assert s3.files == {}


@pytest.mark.parametrize(
    ("qr", "status_code", "says"),
    [
        ({"name": "Ravi Kumar"}, 422, "doesn't match your HealAll name"),
        ({"dob": "01-01-2015"}, 403, "18 and over"),
        ({"dob": "unknown"}, 422, "full date of birth"),
        ({"tamper": (b"01-01-1990", b"01-01-1980")}, 422, "UIDAI issued"),
    ],
)
async def test_a_failed_check_leaves_nothing_behind(client, db_session, make_user, qr, status_code, says):
    user = await make_user()
    resp = await send_qr(client, user, **qr)
    assert resp.status_code == status_code
    assert says in resp.json()["error"]["message"]
    assert (await db_session.execute(select(IdentityCheck))).first() is None
    assert await level(db_session, user) == 1


async def test_one_aadhaar_serves_one_account(client, make_user):
    assert (await send_qr(client, await make_user())).status_code == 200
    again = await send_qr(client, await make_user("A Rao"))
    assert again.status_code == 409
    assert "another account" in again.json()["error"]["message"]
    # The same last four digits under another name are somebody else.
    assert (await send_qr(client, await make_user("Ravi Kumar"), name="Ravi Kumar")).status_code == 200


async def test_consent_must_be_given_to_the_current_wording(client, make_user):
    headers = auth(await make_user())
    body = {"qr_data": make_qr(), "consent": False, "consent_version": CONSENT_VERSION}
    assert (await client.post("/v1/identity/aadhaar", json=body, headers=headers)).status_code == 422
    body = {"qr_data": make_qr(), "consent": True, "consent_version": "2020-01-01"}
    assert (await client.post("/v1/identity/aadhaar", json=body, headers=headers)).status_code == 409


async def test_contact_details_come_first(client, make_user):
    assert (await send_qr(client, await make_user(level=0))).status_code == 403


async def test_errors_never_repeat_what_was_sent(client, make_user):
    body = {**CONSENT, "qr_data": "7" * 9000}
    resp = await client.post("/v1/identity/aadhaar", json=body, headers=auth(await make_user()))
    assert resp.status_code == 422
    assert "7777" not in resp.text


# Withdrawal and name changes ---------------------------------------------------


async def test_withdrawing_removes_everything_even_while_off(client, db_session, make_user, monkeypatch, s3):
    verified, waiting = await make_user(), await make_user("Ravi Kumar")
    await send_qr(client, verified)
    await queue_other_id(client, waiting)
    monkeypatch.setattr(get_settings(), "ID_VERIFICATION_ENABLED", False)
    for user in (verified, waiting):
        resp = await client.delete("/v1/identity", headers=auth(user))
        assert resp.status_code == 200
        assert resp.json()["deleted_at"]
        assert await level(db_session, user) == 1
    assert (await db_session.execute(select(IdentityCheck))).first() is None
    assert s3.files == {}


async def test_changing_name_drops_the_badge(client, db_session, make_user):
    user = await make_user()
    await send_qr(client, user)
    await client.patch("/v1/users/me", json={"name": "Asha  Rao", "city": "Pune"}, headers=auth(user))
    assert await level(db_session, user) == 2
    await client.patch("/v1/users/me", json={"name": "Someone Famous"}, headers=auth(user))
    assert await level(db_session, user) == 1
    assert (await db_session.execute(select(IdentityCheck))).first() is None


async def test_confirming_a_phone_later_keeps_the_badge(client, db_session, make_user):
    user = await make_user()
    await send_qr(client, user)
    await db_session.refresh(user)
    user.email_verified = True
    await auth_service.mark_phone_verified(db_session, user)
    assert user.verification_level == 2


async def test_deleting_the_account_removes_the_record(client, db_session, make_user):
    user = await make_user()
    await send_qr(client, user)
    resp = await client.delete("/v1/users/me", headers=auth(user))
    assert resp.status_code == 204
    assert (await db_session.execute(select(IdentityCheck))).first() is None


# Other IDs and review ------------------------------------------------------------


async def test_review_from_upload_to_badge(client, db_session, make_user, s3):
    member, admin = await make_user(), await make_user("Admin One", roles=(UserRole.ADMIN,))
    await queue_other_id(client, member)
    assert await level(db_session, member) == 1
    assert list(s3.files.values()) == [JPEG]

    queue = (await client.get("/v1/admin/identity", headers=auth(admin))).json()
    assert queue["total"] == 1
    item = queue["items"][0]
    assert (item["member_name"], item["id_type"]) == ("Asha Rao", "voter_id")
    url = f"/v1/admin/identity/{item['check_id']}"

    unseen = await client.post(f"{url}/decision", json={"approve": True}, headers=auth(admin))
    assert unseen.status_code == 409

    picture = await client.post(f"{url}/open", headers=auth(admin))
    assert picture.content == JPEG
    assert picture.headers["cache-control"] == "no-store"
    opened = (await db_session.execute(select(IdentityFileOpen))).scalar_one()
    assert (opened.check_id, opened.member_id, opened.opened_by) == (UUID(item["check_id"]), member.id, admin.id)

    done = await client.post(f"{url}/decision", json={"approve": True}, headers=auth(admin))
    assert done.status_code == 204
    assert s3.files == {}
    assert await level(db_session, member) == 2
    check = await only_check(db_session)
    assert (check.status, check.object_key, check.decided_by, check.last4) == ("approved", None, admin.id, None)
    assert (await client.post(f"{url}/open", headers=auth(admin))).status_code == 409


async def test_rejection_deletes_the_picture_and_lets_them_try_again(client, db_session, make_user, s3):
    member, admin = await make_user(), await make_user("Admin One", roles=(UserRole.HEAD_ADMIN,))
    await queue_other_id(client, member)
    url = f"/v1/admin/identity/{(await only_check(db_session)).id}/decision"
    assert (await client.post(url, json={"approve": False}, headers=auth(admin))).status_code == 422
    body = {"approve": False, "reason": "number_visible"}
    assert (await client.post(url, json=body, headers=auth(admin))).status_code == 204
    assert s3.files == {}
    mine = (await client.get("/v1/identity", headers=auth(member))).json()["check"]
    assert (mine["status"], mine["reject_reason"]) == ("rejected", "number_visible")
    assert (await send_qr(client, member)).status_code == 200


@pytest.mark.parametrize("role", [UserRole.HELPER, UserRole.CASE_VERIFIER, UserRole.MODERATOR])
async def test_only_admins_review(client, db_session, make_user, role):
    await queue_other_id(client, await make_user())
    other = auth(await make_user("Not Admin", roles=(role,)))
    check_id = (await only_check(db_session)).id
    assert (await client.get("/v1/admin/identity", headers=other)).status_code == 403
    assert (await client.post(f"/v1/admin/identity/{check_id}/open", headers=other)).status_code == 403


async def test_admins_cant_review_themselves(client, db_session, make_user):
    admin = await make_user(roles=(UserRole.ADMIN,))
    await queue_other_id(client, admin)
    check_id = (await only_check(db_session)).id
    assert (await client.post(f"/v1/admin/identity/{check_id}/open", headers=auth(admin))).status_code == 403


async def test_no_decision_while_the_picture_cant_be_deleted(client, db_session, make_user, s3):
    member, admin = await make_user(), await make_user("Admin One", roles=(UserRole.ADMIN,))
    await queue_other_id(client, member)
    check_id = (await only_check(db_session)).id
    s3.down = True
    body = {"approve": False, "reason": "unreadable"}
    resp = await client.post(f"/v1/admin/identity/{check_id}/decision", json=body, headers=auth(admin))
    assert resp.status_code == 400
    assert (await only_check(db_session)).status == "pending"


async def test_an_expired_picture_says_so(client, db_session, make_user, s3):
    await queue_other_id(client, await make_user())
    admin = await make_user("Admin One", roles=(UserRole.ADMIN,))
    s3.files.clear()
    resp = await client.post(f"/v1/admin/identity/{(await only_check(db_session)).id}/open", headers=auth(admin))
    assert resp.status_code == 404
    assert "expired" in resp.json()["error"]["message"]


@pytest.mark.parametrize(
    "change",
    [
        {"id_type": "aadhaar"},
        {"number_covered": False},
        {"image_base64": base64.b64encode(b"%PDF-1.7 whole ID").decode()},
        {"image_base64": "not base64!"},
    ],
)
async def test_other_id_refuses(client, make_user, s3, change):
    resp = await client.post("/v1/identity/other-id", json={**OTHER_ID, **change}, headers=auth(await make_user()))
    assert resp.status_code == 422
    assert s3.files == {}


async def test_one_submission_at_a_time(client, make_user, s3):
    user = await make_user()
    await queue_other_id(client, user)
    assert (await client.post("/v1/identity/other-id", json=OTHER_ID, headers=auth(user))).status_code == 409
    assert len(s3.files) == 1
