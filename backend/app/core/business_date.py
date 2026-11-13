"""
Business calendar date for Attendly.

The business runs in India, but the server (Vercel) runs in UTC, so `date.today()` is the previous day
between 00:00 and 05:30 IST. Everything that means "today" for the business (default attendance date,
the date a wage change starts, dashboard "today" figures, the default payroll/analytics month) must use
business_today() instead.

Only calendar dates are affected. Stored timestamps (created_at, login throttling, trusted devices) are
instants and stay in UTC.

India Standard Time is UTC+05:30 all year with no daylight saving, so a fixed offset is exactly
Asia/Kolkata and does not depend on the server having a time-zone database installed.
"""
from datetime import date, datetime, timedelta, timezone

BUSINESS_TIMEZONE = timezone(timedelta(hours=5, minutes=30), name="Asia/Kolkata")


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def business_today() -> date:
    """The current calendar date in India (Asia/Kolkata)."""
    return _utc_now().astimezone(BUSINESS_TIMEZONE).date()
