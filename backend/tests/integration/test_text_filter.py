"""The abusive-language filter: what it stops, and what it must let through."""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token
from app.models.post import Post, PostStatus
from app.models.user import User
from app.services.text_filter import MESSAGE, is_abusive


@pytest.mark.parametrize(
    "text",
    [
        "You are a slut",
        "SLUT!",
        "what a sluuuut",
        "5lut",
        "sl*t",
        "tu chutiya hai",
        "Chutiyaaa",
        "तू चूतिया है",
        "रंडी।",
        "abe bhosdike, sun",
    ],
)
def test_abusive(text: str) -> None:
    assert is_abusive(text)


@pytest.mark.parametrize(
    "text",
    [
        "I survived rape and need a counsellor",
        "He abuses me and I feel suicidal",
        "Moving from Scunthorpe to Katwa, need assistance",
        "Flight to Niger on Friday",
        "I'm so fucking tired of hospitals",
        "Need O+ blood at AIIMS by 6 PM!!!",
        "Dalit rights lawyer needed, my landlord used my caste against me",
        "Bed 5 * 6 feet, floor 2 * 3",
        "मुझे मदद चाहिए",
        "",
    ],
)
def test_allowed(text: str) -> None:
    assert not is_abusive(text)


async def _member(db: AsyncSession) -> tuple[User, dict[str, str]]:
    user = User(
        name="Filter Test",
        phone="+914444440901",
        email="filter@example.com",
        city="Delhi",
        age_range="25-34",
        roles=["helper", "help_seeker"],
        verification_level=1,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    token = create_access_token(subject=str(user.id), roles=user.roles, verification_level=user.verification_level)
    return user, {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_api_refuses_abusive_posts_comments_and_profiles(client: AsyncClient, db_session: AsyncSession) -> None:
    user, headers = await _member(db_session)
    post = Post(
        author_id=user.id,
        title="A live request",
        description="Something ordinary that needs doing.",
        category="navigation",
        urgency="normal",
        city="Delhi",
        status=PostStatus.ACTIVE.value,
    )
    db_session.add(post)
    await db_session.commit()

    new_post = {
        "title": "Help with a form",
        "description": "This chutiya clerk will not take my papers.",
        "category": "navigation",
        "city": "Delhi, Delhi",
        "address": "Near the main gate",
        "pincode": "110029",
    }
    refused = [
        await client.post("/v1/posts", json=new_post, headers=headers),
        await client.post(f"/v1/posts/{post.id}/comments", json={"body": "you slut"}, headers=headers),
        await client.patch("/v1/users/me", json={"bio": "gandu"}, headers=headers),
        await client.post("/v1/users/me/skills", json={"skill": "being a slut"}, headers=headers),
    ]
    for response in refused:
        assert response.status_code == 422, response.text
        assert response.json()["error"]["message"] == MESSAGE

    new_post["description"] = "This clerk will not take my papers."
    assert (await client.post("/v1/posts", json=new_post, headers=headers)).status_code == 201
    allowed = await client.post(f"/v1/posts/{post.id}/comments", json={"body": "On my way"}, headers=headers)
    assert allowed.status_code == 201
