"""Fill a local HealAll database with made-up people for the iPhone app's tests.

Run from backend/ with its environment: python ../ios/scripts/seed_test_data.py
Refuses to touch anything but a development database on this machine.
"""

import asyncio
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.engine import make_url

from app.core.config import get_settings
from app.db.session import async_session_maker
from app.models.case import Case, CaseHelper, CaseHelperStatus, CaseStatus
from app.models.comment import Comment
from app.models.invite import InviteCode
from app.models.message import Conversation, DMConsentRequest, DMConsentStatus, Message
from app.models.post import Post, PostStatus, PostVerificationVote, VoteDecision
from app.models.user import User, UserSkill

# Newer parts of the server, so the app can be tested with and without them.
try:
    from app.models.announcement import Announcement
except ImportError:
    Announcement = None
try:
    from app.models.signup import SignupModeChange
except ImportError:
    SignupModeChange = None

NOW = datetime.now(UTC)

# A society, and who it's for, on some of the posts below, if the server has them.
EXTRAS = {
    "O+ blood needed at Sassoon Hospital by 8 PM": {"society": "Palm Grove Heights", "on_behalf_of": "family"},
    "Two people to move a hospital bed on Sunday": {"society": "Lotus Court", "on_behalf_of": "family"},
}

PEOPLE = {
    "asha": ("Asha Rao", "Mumbai, Maharashtra", "I drive on weekends and know my way around hospital paperwork."),
    "ravi": ("Ravi Iyer", "Mumbai, Maharashtra", "Retired teacher. Maths, forms and long phone queues."),
    "meera": ("Meera Joshi", "Pune, Maharashtra", None),
    "farhan": ("Farhan Ali", "Delhi, Delhi", None),
    "neha": ("Neha Kulkarni", "Mumbai, Maharashtra", None),
    "troll": ("Vikram Testcase", "Delhi, Delhi", None),
}

# author, title, description, category, urgency, city, status, hours ago
POSTS = [
    ("meera", "O+ blood needed at Sassoon Hospital by 8 PM",
     "My father has surgery tonight and the blood bank is short of two units. Donors need to bring a photo ID and "
     "should have eaten. I can arrange a cab both ways.",
     "urgent", "critical", "Pune, Maharashtra", "active", 1),
    ("ravi", "Help filling in a pension form",
     "The online form keeps rejecting my bank details. I have every paper ready and need someone patient on a call "
     "for half an hour.",
     "navigation", "normal", "Mumbai, Maharashtra", "active", 5),
    ("neha", "Two people to move a hospital bed on Sunday",
     "We're bringing my grandmother home from hospital. The bed has to go up one floor and there is no lift. Tea and "
     "lunch on us.",
     "on_ground", "high", "Mumbai, Maharashtra", "active", 9),
    ("farhan", "Someone to talk to after a hard month",
     "I moved to a new city for work and don't know anyone yet. A call or a walk once a week would help a lot.",
     "emotional_support", "normal", "Delhi, Delhi", "active", 26),
    ("neha", "Teach my mother to use UPI safely",
     "She wants to pay for groceries herself and is worried about scams. One or two short sessions in Marathi would "
     "be enough.",
     "skill_sharing", "low", "Mumbai, Maharashtra", "active", 50),
    ("troll", "Buy my miracle course, limited seats",
     "This made-up request breaks the rules on purpose, so the tests have something to report and someone to block.",
     "mentorship", "low", "Delhi, Delhi", "active", 70),
    ("asha", "Tutor for my niece's Class 10 science exam",
     "She is stuck on electricity and light. Two evenings a week until the exam, online or near Dadar.",
     "mentorship", "normal", "Mumbai, Maharashtra", "active", 80),
    ("farhan", "Wheelchair to borrow for one week",
     "My aunt is visiting for a check-up at AIIMS and can't walk far. We will collect it and bring it back clean.",
     "on_ground", "high", "Delhi, Delhi", "submitted", 3),
    ("meera", "Reading practice for a first-generation student",
     "He is in Class 6 and is shy about reading aloud. Thirty minutes twice a week on video would help.",
     "mentorship", "low", "Pune, Maharashtra", "submitted", 6),
]


async def seed() -> None:
    settings = get_settings()
    host = make_url(str(settings.DATABASE_URL)).host
    if settings.APP_ENV != "development" or host not in {"localhost", "127.0.0.1"}:
        raise SystemExit(f"Refusing to seed: APP_ENV={settings.APP_ENV}, database host={host}")

    async with async_session_maker() as db:
        if (await db.execute(select(User).where(User.email == "asha@example.com"))).scalar_one_or_none():
            print("Already seeded")
            return
        people: dict[str, User] = {}
        for index, (key, (name, city, bio)) in enumerate(PEOPLE.items()):
            people[key] = User(
                name=name, city=city, bio=bio, email=f"{key}@example.com", phone=f"+9190000000{index:02d}",
                age_range="25-34", roles=["helper", "help_seeker"], verification_level=1,
                phone_verified=True, email_verified=True, is_active=True, created_at=NOW - timedelta(days=60),
            )  # fmt: skip
            db.add(people[key])
        await db.flush()
        if SignupModeChange:
            db.add(SignupModeChange(invite_required=False))
        for days, pinned, title, body in [
            (20, True, "Welcome to HealAll", "A made-up announcement.\n\nHealAll will never ask you for money."),
            (1, False, "The case page has a new look",
             "Made-up news for the tests. Read more at https://healallindia.com/changelog."),
        ]:
            if Announcement:
                db.add(Announcement(title=title, body=body, pinned=pinned, created_at=NOW - timedelta(days=days)))
        for skill in ("First aid", "Driving", "Marathi"):
            db.add(UserSkill(user_id=people["asha"].id, skill=skill))
        db.add(InviteCode(
            code="HEAL-IOSTEST1", created_by=people["ravi"].id, max_uses=10, use_count=0,
            expires_at=NOW + timedelta(days=30), revoked=False,
        ))  # fmt: skip

        posts: list[Post] = []
        for author, title, description, category, urgency, city, status, hours in POSTS:
            post = Post(
                author_id=people[author].id, title=title, description=description, category=category,
                urgency=urgency, city=city, address="Near the main gate", pincode="400014",
                latitude=19.0178, longitude=72.8478, status=PostStatus(status).value,
                created_at=NOW - timedelta(hours=hours),
            )  # fmt: skip
            if hasattr(Post, "society_key"):
                from app.services.society import society_key

                for name, value in EXTRAS.get(title, {}).items():
                    setattr(post, name, value)
                post.society_key = society_key(post.society) if post.society else None
            db.add(post)
            posts.append(post)
        await db.flush()

        # Two of the three approvals, so the tests' own vote makes it live.
        for voter in ("ravi", "neha"):
            db.add(PostVerificationVote(
                post_id=posts[7].id, voter_id=people[voter].id, decision=VoteDecision.APPROVE.value
            ))  # fmt: skip

        for post in posts:
            if post.status == PostStatus.ACTIVE.value:
                db.add(Case(post_id=post.id, status=CaseStatus.ACTIVE.value))
        await db.flush()
        own_case = (await db.execute(select(Case).where(Case.post_id == posts[6].id))).scalar_one()
        db.add(CaseHelper(case_id=own_case.id, user_id=people["ravi"].id, status=CaseHelperStatus.ACTIVE.value))

        db.add(Comment(post_id=posts[1].id, author_id=people["neha"].id, body="The IFSC code changed last year, check that first."))
        db.add(Comment(post_id=posts[1].id, author_id=people["troll"].id, body="A rude made-up comment, here to be hidden."))

        db.add(DMConsentRequest(
            from_user_id=people["farhan"].id, to_user_id=people["asha"].id, post_id=posts[6].id,
            status=DMConsentStatus.PENDING.value,
        ))  # fmt: skip
        consent = DMConsentRequest(
            from_user_id=people["ravi"].id, to_user_id=people["asha"].id, post_id=posts[6].id,
            status=DMConsentStatus.ACCEPTED.value, responded_at=NOW,
        )  # fmt: skip
        db.add(consent)
        await db.flush()
        pair = sorted([people["asha"].id, people["ravi"].id])
        chat = Conversation(consent_id=consent.id, user_a=pair[0], user_b=pair[1])
        db.add(chat)
        await db.flush()
        for minutes, sender, body in [
            (1500, "ravi", "Hello Asha, I taught science for thirty years. Happy to help your niece."),
            (1490, "asha", "That would be wonderful! Are Tuesdays and Thursdays all right?"),
            (30, "ravi", "Both work. Shall we start with Ohm's law?"),
        ]:
            db.add(Message(
                conversation_id=chat.id, sender_id=people[sender].id, body=body,
                created_at=NOW - timedelta(minutes=minutes),
            ))  # fmt: skip
        await db.commit()
        print("Seeded made-up members and requests")


if __name__ == "__main__":
    asyncio.run(seed())
