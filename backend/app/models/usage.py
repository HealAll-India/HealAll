"""Usage totals for the admin analytics page. Totals only, never who."""

from datetime import date

from sqlalchemy import Date, Integer
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class MonthlyActiveMembers(Base):
    """How many different members used HealAll in a month (the month's first day, IST)."""

    __tablename__ = "monthly_active_members"

    month: Mapped[date] = mapped_column(Date, primary_key=True)
    members: Mapped[int] = mapped_column(Integer, nullable=False)
