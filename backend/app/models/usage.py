"""Usage totals for the admin analytics page and the home page. Totals only, never who."""

from datetime import date

from sqlalchemy import Date, Integer
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class MonthlyActiveMembers(Base):
    """How many different members used HealAll in a month (the month's first day, IST)."""

    __tablename__ = "monthly_active_members"

    month: Mapped[date] = mapped_column(Date, primary_key=True)
    members: Mapped[int] = mapped_column(Integer, nullable=False)


class DailyCodeEmails(Base):
    """How many sign-in code emails were sent on a UTC day, as the email plan counts them."""

    __tablename__ = "daily_code_emails"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    sent: Mapped[int] = mapped_column(Integer, nullable=False)


class DailyVisitors(Base):
    """How many different browsers visited on a day in India, and how many never had before.

    Each browser remembers for itself that it was counted, so nothing about a
    visitor reaches this table. All-time visitors are the sum of ``new_visitors``.
    """

    __tablename__ = "daily_visitors"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    visitors: Mapped[int] = mapped_column(Integer, nullable=False)
    new_visitors: Mapped[int] = mapped_column(Integer, nullable=False)
