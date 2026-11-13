"""
Abuse protection for the shared, anonymous demo account (see app/core/limits.py for the numbers).

- demo_write_guard: dependency for every endpoint that changes data. For the demo account it applies a
  per-client rate limit; for the admin account it is exactly get_current_admin.
- enforce_demo_quota: caps how many rows of a kind the demo account may hold.
- demo_login_rate_limit: per-client rate limit on POST /auth/demo-login.

The rate limits live in process memory, so they are per server instance (best effort). The quotas are
checked against the database and hold regardless of how many instances run.
"""
import threading
import time
from collections import deque
from typing import Deque, Dict

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from ..core.limits import DEMO_LOGINS_PER_MINUTE, DEMO_WRITES_PER_MINUTE
from ..core.security import get_current_admin

_WINDOW_SECONDS = 60.0
_MAX_TRACKED_CLIENTS = 5000


class SlidingWindowLimiter:
    """Allows at most `limit` events per `window` seconds per key. Thread-safe (sync endpoints run in a pool)."""

    def __init__(self, limit: int, window: float = _WINDOW_SECONDS):
        self.limit = limit
        self.window = window
        self._events: Dict[str, Deque[float]] = {}
        self._lock = threading.Lock()

    def allow(self, key: str, now: float = None) -> bool:
        now = time.monotonic() if now is None else now
        with self._lock:
            if len(self._events) > _MAX_TRACKED_CLIENTS:
                self._events.clear()  # bounded memory; worst case a client gets a fresh window
            events = self._events.setdefault(key, deque())
            while events and now - events[0] >= self.window:
                events.popleft()
            if len(events) >= self.limit:
                return False
            events.append(now)
            return True


demo_write_limiter = SlidingWindowLimiter(DEMO_WRITES_PER_MINUTE)
demo_login_limiter = SlidingWindowLimiter(DEMO_LOGINS_PER_MINUTE)


def client_key(request: Request) -> str:
    # Same rule as the MPIN throttle: Vercel overwrites X-Forwarded-For with the real client address.
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _too_many(message: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=message,
                         headers={"Retry-After": str(int(_WINDOW_SECONDS))})


def demo_write_guard(request: Request, current_admin: dict = Depends(get_current_admin)) -> dict:
    if current_admin.get("is_demo") and not demo_write_limiter.allow(client_key(request)):
        raise _too_many("The demo is receiving too many changes. Please wait a minute and try again.")
    return current_admin


def demo_login_rate_limit(request: Request) -> None:
    if not demo_login_limiter.allow(client_key(request)):
        raise _too_many("Too many demo logins. Please wait a minute and try again.")


def enforce_demo_quota(db: Session, current_admin: dict, model, limit: int, what: str, *criteria) -> None:
    """Rejects creating another `model` row when the demo account already holds `limit` of them."""
    if not current_admin.get("is_demo"):
        return
    count = db.query(model).filter(model.account_id == current_admin["account_id"], *criteria).count()
    if count >= limit:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"The demo account is limited to {limit} {what}. Remove some existing ones first.",
        )
