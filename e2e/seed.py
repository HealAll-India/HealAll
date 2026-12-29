import asyncio, json, random
from app.core.security import create_access_token
from app.db.session import async_session_maker
from app.models.privacy import UserPrivacySettings
from app.models.user import User, UserSkill
from datetime import UTC, datetime, timedelta
GONE = datetime.now(UTC)
LATER = GONE + timedelta(days=3)
async def main():
    r = random.Random(4); out = {}
    first = "Aarav Aisha Bala Chitra Deepak Esha Farhan Gita Harish Isha Jatin Kavya Lakshmi Manoj Neha Omkar Rahul Sana Tara Uma Vikram Yash Zoya".split()
    last = "Rao Khan Singh Iyer Das Patel Nair Gupta Bose Reddy".split()
    cities = ["Pune, Maharashtra", "Mumbai, Maharashtra", "Delhi, Delhi", "Gurugram, Haryana", "Bengaluru, Karnataka", "Kochi, Kerala"]
    skills = ["Driving", "Hindi", "Teaching maths", "First aid", "Cooking", "Legal paperwork", "Coding", "Tamil", "Elder care visits", "Photography"]
    async with async_session_maker() as db:
        for i in range(72):
            key = {0: "asha", 1: "ravi"}.get(i, f"m{i}")
            name = {0: "Asha Rao", 1: "Ravi Iyer"}.get(i, f"{r.choice(first)} {r.choice(last)}")
            u = User(name=name, phone=f"+9190000000{i:02d}", email=f"{key}@example.com", city=r.choice(cities), age_range="25-34",
                     roles=["helper", "admin"] if i == 0 else ["helper"], deleted_at=GONE if i == 70 else None, suspended_until=LATER if i == 71 else None, verification_level=2 if r.random() < .2 else 1, email_verified=True,
                     )
            db.add(u); await db.flush()
            for s in r.sample(skills, r.randrange(6)): db.add(UserSkill(user_id=u.id, skill=s))
            if i % 7 == 6: db.add(UserPrivacySettings(user_id=u.id, show_full_city=False))
            if i < 6:
                out[key] = {"token": create_access_token(str(u.id), u.roles, 1, session_id="x"), "user": {"id": str(u.id), "name": name, "email": u.email,
                    "phone": u.phone, "city": u.city, "age_range": u.age_range, "roles": u.roles, "verification_level": 1, "avatar_url": None}}
        await db.commit()
    json.dump(out, open("/tmp/people.json", "w"))
asyncio.run(main())
