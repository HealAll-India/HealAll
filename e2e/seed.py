"""A made-up admin, and print their token for the browser."""
import asyncio, json, pathlib
from app.core.security import create_access_token
from app.db.session import async_session_maker
from app.models.user import User

async def main():
    async with async_session_maker() as db:
        u = User(name="Asha Rao", phone="+919100000001", email="asha@example.com", city="Pune", age_range="25-34",
                 roles=["admin"], verification_level=1, phone_verified=True, email_verified=True)
        db.add(u); await db.commit(); await db.refresh(u)
        t = create_access_token(subject=str(u.id), roles=u.roles, verification_level=1)
        pathlib.Path("../e2e/admin.json").write_text(json.dumps({"t": t, "id": str(u.id)}))
asyncio.run(main())
