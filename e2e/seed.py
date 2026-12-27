import asyncio, json
from datetime import UTC, datetime, timedelta
from app.core.security import create_access_token
from app.db.session import async_session_maker
from app.models.announcement import Announcement
from app.models.user import User
NOW = datetime.now(UTC)
async def main():
    out = {}
    async with async_session_maker() as db:
        for i, (key, name, roles) in enumerate([("member", "Asha Rao", ["helper", "help_seeker"]), ("admin", "Ravi Iyer", ["admin"])]):
            u = User(name=name, phone=f"+9190000000{i:02d}", email=f"{key}@example.com", city="Pune, Maharashtra", age_range="25-34",
                     roles=roles, verification_level=1, phone_verified=True, email_verified=True, created_at=NOW - timedelta(days=60))
            db.add(u); await db.flush()
            out[key] = {"token": create_access_token(str(u.id), roles, 1), "user": {"id": str(u.id), "name": name, "email": u.email,
                "phone": u.phone, "city": u.city, "age_range": u.age_range, "roles": roles, "verification_level": 1, "avatar_url": None}}
        for days, title, body, pinned in [
            (20, "Welcome to HealAll (sample)", "This is a made-up announcement to show how the page looks.\n\nHealAll will never ask you for money.", True),
            (0.1, "The case page has a new look (sample)", "You can now see every helper on a case and what's left to do.\n\nRead more at https://healallindia.com/changelog.", False),
            (3, "Pune meetup this Sunday (sample)", "A made-up event, with a made-up place.", False)] + [
            (30 + n, f"Older sample {n}", "Made-up news from a while ago.", False) for n in range(20)]:
            db.add(Announcement(title=title, body=body, pinned=pinned, created_at=NOW - timedelta(days=days)))
        await db.commit()
    json.dump(out, open("/tmp/people.json", "w"))
asyncio.run(main())
