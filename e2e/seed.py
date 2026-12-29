"""Made-up people for the on-screen test."""

import asyncio
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from app.db.session import async_session_maker
from app.models.invite import InviteCode
from app.models.user import User


async def main() -> None:
    async with async_session_maker() as db:
        db.add(InviteCode(code="HEAL-SAMPLE1", created_by=uuid4(), max_uses=9, expires_at=datetime.now(UTC) + timedelta(days=1)))
        db.add(
            User(name="Meera Sample", phone="+919100000001", email="meera@example.com", city="Pune, Maharashtra",
                 age_range="25-34", roles=["helper"], verification_level=1, phone_verified=True, email_verified=True)
        )
        await db.commit()


asyncio.run(main())
