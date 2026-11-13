"""
Regression tests for: India business date (Asia/Kolkata), displayed current worker wage, reserved MPIN 1234.

Run (local disposable database only):
    TEST_DATABASE_URL=postgresql://localhost:5432/attendly_test venv/bin/python -m tests.test_india_date_and_mpin
"""
import os
import sys
from contextlib import contextmanager
from datetime import date, datetime, timezone
from decimal import Decimal

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from tests.test_db_guard import enforce_test_database
enforce_test_database()

from fastapi.testclient import TestClient

import app.core.business_date as business_date
from app.main import app
from app.core import database
from app.core.config import settings
from app.core.security import create_access_token, hash_mpin, verify_mpin
from app.models.admin import AdminSettings
from app.models.login_attempt import LoginAttempt
from app.models.worker import Worker
from app.models.worker_wage import WorkerWageHistory

assert database.engine.url.host in ("localhost", "127.0.0.1"), "tests must run against a local database"

client = TestClient(app)
_created_accounts = []

# Instants either side of midnight in India (IST = UTC+05:30).
BEFORE_MIDNIGHT_OCT31 = datetime(2026, 10, 31, 18, 29, 59, tzinfo=timezone.utc)   # 31 Oct 23:59:59 IST
AFTER_MIDNIGHT_NOV1 = datetime(2026, 10, 31, 18, 30, 0, tzinfo=timezone.utc)      # 1 Nov 00:00:00 IST
EARLY_MORNING_NOV1 = datetime(2026, 10, 31, 20, 0, 0, tzinfo=timezone.utc)        # 1 Nov 01:30 IST (UTC date: 31 Oct)
EARLY_MORNING_DEC1 = datetime(2026, 11, 30, 23, 0, 0, tzinfo=timezone.utc)        # 1 Dec 04:30 IST (UTC date: 30 Nov)


@contextmanager
def utc_clock(instant: datetime):
    """Pins the server clock used for the business date (the real UTC instant, as on Vercel)."""
    original = business_date._utc_now
    business_date._utc_now = lambda: instant
    try:
        yield
    finally:
        business_date._utc_now = original


def _new_account(title, mpin=None):
    db = database.SessionLocal()
    try:
        acc = AdminSettings(app_title=title, account_type="admin", is_demo=False,
                            hashed_mpin=hash_mpin(mpin) if mpin else None)
        db.add(acc)
        db.commit()
        db.refresh(acc)
        _created_accounts.append(acc.id)
        token = create_access_token({"sub": str(acc.id), "account_id": acc.id, "is_demo": False}, account=acc)
        return acc.id, {"Authorization": f"Bearer {token}"}
    finally:
        db.close()


def _cleanup():
    db = database.SessionLocal()
    try:
        for acc_id in _created_accounts:
            acc = db.get(AdminSettings, acc_id)
            if acc:
                db.delete(acc)  # ON DELETE CASCADE removes the account's workers, wages, attendance, advances
        db.commit()
    finally:
        db.close()


def _wage_rows(worker_id):
    db = database.SessionLocal()
    try:
        return [(r.effective_from.isoformat(), Decimal(r.daily_wage)) for r in db.query(WorkerWageHistory)
                .filter(WorkerWageHistory.worker_id == worker_id).order_by(WorkerWageHistory.effective_from).all()]
    finally:
        db.close()


# --- 1. India business date ---------------------------------------------------------------------------

def test_business_today_conversion():
    cases = [
        (BEFORE_MIDNIGHT_OCT31, date(2026, 10, 31)),
        (AFTER_MIDNIGHT_NOV1, date(2026, 11, 1)),
        (EARLY_MORNING_NOV1, date(2026, 11, 1)),
        (EARLY_MORNING_DEC1, date(2026, 12, 1)),
        (datetime(2026, 12, 31, 18, 30, tzinfo=timezone.utc), date(2027, 1, 1)),     # New Year, 00:00 IST
        (datetime(2026, 6, 15, 12, 0, tzinfo=timezone.utc), date(2026, 6, 15)),      # ordinary afternoon
    ]
    for instant, expected in cases:
        with utc_clock(instant):
            assert business_date.business_today() == expected, (instant, business_date.business_today())
        # Where UTC and India dates differ, the old date.today() on a UTC server was a day behind.
    assert EARLY_MORNING_NOV1.date() == date(2026, 10, 31) and EARLY_MORNING_DEC1.date() == date(2026, 11, 30)

    try:
        from zoneinfo import ZoneInfo
        kolkata = ZoneInfo("Asia/Kolkata")
        for instant, _ in cases:
            assert instant.astimezone(kolkata).date() == instant.astimezone(business_date.BUSINESS_TIMEZONE).date()
        print("✔ Business date: fixed UTC+05:30 matches the Asia/Kolkata tz database on all cases.")
    except Exception:  # tz database not installed: the fixed-offset cases above still apply
        pass
    print("✔ Business date: 23:59:59 IST stays on 31 Oct; 00:00 IST is 1 Nov; 04:30 IST on 1 Dec is 1 Dec; New Year rolls over.")


def test_attendance_default_date_uses_india_date():
    _, h = _new_account("IST-ATT")
    with utc_clock(EARLY_MORNING_NOV1):
        assert client.get("/api/attendance/by-date", headers=h).json()["date"] == "2026-11-01"
    with utc_clock(BEFORE_MIDNIGHT_OCT31):
        assert client.get("/api/attendance/by-date", headers=h).json()["date"] == "2026-10-31"
    # An explicit date (what the app always sends) is used exactly as given.
    with utc_clock(EARLY_MORNING_NOV1):
        assert client.get("/api/attendance/by-date?date=2026-10-15", headers=h).json()["date"] == "2026-10-15"
    print("✔ Attendance: default muster date is the India date either side of midnight; explicit dates unchanged.")


def test_dashboard_payroll_analytics_defaults_use_india_date():
    acc, h = _new_account("IST-DASH")
    w = client.post("/api/workers", headers=h, json={"name": "Dash Worker", "daily_wage": 500,
                                                     "effective_from": "2026-01-01"}).json()
    site = client.post("/api/sites", headers=h, json={"name": "Dash Site"}).json()
    for d, units in (("2026-10-31", 1), ("2026-11-01", 1.5)):
        client.post("/api/attendance/batch-save", headers=h, json={"date": d, "records": [
            {"worker_id": w["id"], "site_id": site["id"], "work_units": units}]})
    client.post("/api/advances", headers=h, json={"worker_id": w["id"], "amount": 200, "date": "2026-11-01"})

    with utc_clock(AFTER_MIDNIGHT_NOV1):  # 1 Nov 00:00 IST, first day of the month
        d = client.get("/api/dashboard", headers=h).json()
        assert d["today"] == "2026-11-01" and d["month_name"] == "November 2026"
        assert Decimal(d["today_total_work_units"]) == Decimal("1.5") and d["today_marked_workers"] == 1
        assert Decimal(d["current_month_gross"]) == Decimal("750") and Decimal(d["current_month_advances"]) == Decimal("200")
        p = client.get("/api/payroll/monthly", headers=h).json()
        assert (p["year"], p["month"]) == (2026, 11) and Decimal(p["total_gross_wages"]) == Decimal("750")
        assert Decimal(p["total_net_payable"]) == Decimal("550")
        a = client.get("/api/sites/analytics", headers=h).json()
        assert (a["year"], a["month"]) == (2026, 11) and Decimal(a["total_labour_expense"]) == Decimal("750")

    with utc_clock(BEFORE_MIDNIGHT_OCT31):  # one second earlier: still 31 Oct in India
        d = client.get("/api/dashboard", headers=h).json()
        assert d["today"] == "2026-10-31" and d["month_name"] == "October 2026"
        assert Decimal(d["today_total_work_units"]) == Decimal("1") and Decimal(d["current_month_gross"]) == Decimal("500")
        assert Decimal(d["current_month_advances"]) == Decimal("0")
        assert client.get("/api/payroll/monthly", headers=h).json()["month"] == 10
        assert client.get("/api/sites/analytics", headers=h).json()["month"] == 10

    # Explicitly requested months are unaffected by the clock.
    with utc_clock(EARLY_MORNING_DEC1):
        p = client.get("/api/payroll/monthly?year=2026&month=10", headers=h).json()
        assert Decimal(p["total_gross_wages"]) == Decimal("500")
        assert client.get("/api/dashboard", headers=h).json()["today"] == "2026-12-01"
    print("✔ Dashboard / payroll / analytics: 'today' and the default month follow the India date at midnight "
          "(incl. 1st of month); explicit months unchanged.")


def test_wage_change_and_new_worker_start_on_india_date():
    _, h = _new_account("IST-WAGE")
    with utc_clock(EARLY_MORNING_NOV1):  # 01:30 IST on 1 Nov; the UTC date is still 31 Oct
        w = client.post("/api/workers", headers=h, json={"name": "New Worker", "daily_wage": 600}).json()
    assert _wage_rows(w["id"]) == [("2026-11-01", Decimal("600"))], "a new worker's first rate starts on the India date"

    old = client.post("/api/workers", headers=h, json={"name": "Old Worker", "daily_wage": 600,
                                                       "effective_from": "2026-01-01"}).json()
    with utc_clock(BEFORE_MIDNIGHT_OCT31):
        client.put(f"/api/workers/{old['id']}", headers=h, json={"daily_wage": 650})
    with utc_clock(EARLY_MORNING_NOV1):
        client.put(f"/api/workers/{old['id']}", headers=h, json={"daily_wage": 700})
    assert _wage_rows(old["id"]) == [("2026-01-01", Decimal("600")), ("2026-10-31", Decimal("650")),
                                     ("2026-11-01", Decimal("700"))], _wage_rows(old["id"])

    for d in ("2026-10-30", "2026-10-31", "2026-11-01"):
        client.post("/api/attendance/batch-save", headers=h, json={"date": d, "records": [
            {"worker_id": old["id"], "work_units": 1}]})
    oct_row = next(r for r in client.get("/api/payroll/monthly?year=2026&month=10", headers=h).json()["rows"]
                   if r["worker_id"] == old["id"])
    nov_row = next(r for r in client.get("/api/payroll/monthly?year=2026&month=11", headers=h).json()["rows"]
                   if r["worker_id"] == old["id"])
    assert Decimal(oct_row["gross_earnings"]) == Decimal("1250"), "30 Oct @600 + 31 Oct @650"
    assert Decimal(nov_row["gross_earnings"]) == Decimal("700"), "the change made at 01:30 IST applies from 1 Nov"
    print("✔ Wages: a change made at 23:59 IST starts that day, one made at 01:30 IST starts the next India day; "
          "payroll applies each from the right date.")


# --- 2. Displayed current wage --------------------------------------------------------------------------

def test_workers_list_shows_effective_wage_without_writing():
    acc, h = _new_account("WAGE-DISPLAY")
    with utc_clock(datetime(2026, 11, 13, 6, 0, tzinfo=timezone.utc)):  # 13 Nov IST
        past = client.post("/api/workers", headers=h, json={"name": "A Past", "daily_wage": 600, "effective_from": "2026-01-01"}).json()
        client.post(f"/api/workers/{past['id']}/wages", headers=h, json={"daily_wage": 650, "effective_from": "2026-06-01"})
        current = client.post("/api/workers", headers=h, json={"name": "B Current", "daily_wage": 600, "effective_from": "2026-01-01"}).json()
        client.post(f"/api/workers/{current['id']}/wages", headers=h, json={"daily_wage": 720, "effective_from": "2026-11-13"})
        future = client.post("/api/workers", headers=h, json={"name": "C Future", "daily_wage": 600, "effective_from": "2026-01-01"}).json()
        client.post(f"/api/workers/{future['id']}/wages", headers=h, json={"daily_wage": 800, "effective_from": "2026-12-01"})
        listed = {w["name"]: Decimal(w["daily_wage"]) for w in client.get("/api/workers", headers=h).json()}
    assert listed == {"A Past": Decimal("650"), "B Current": Decimal("720"), "C Future": Decimal("600")}, listed

    db = database.SessionLocal()
    history_before = db.query(WorkerWageHistory).filter(WorkerWageHistory.account_id == acc).count()
    db.close()

    # Time passes into December: the scheduled ₹800 is now in effect, but nothing has edited wages since,
    # so the stored worker.daily_wage cache still says ₹600.
    with utc_clock(datetime(2026, 11, 30, 20, 0, tzinfo=timezone.utc)):  # 1 Dec 01:30 IST (UTC still 30 Nov)
        for _ in range(3):  # viewing / refreshing repeatedly
            listed = {w["name"]: Decimal(w["daily_wage"]) for w in client.get("/api/workers", headers=h).json()}
            assert listed["C Future"] == Decimal("800"), listed
        assert Decimal(client.get("/api/workers?is_active=true", headers=h).json()[2]["daily_wage"]) == Decimal("800")
        detail = client.get(f"/api/workers/{future['id']}/detail", headers=h).json()
        assert Decimal(detail["worker"]["daily_wage"]) == Decimal("800"), "worker detail header shows the current rate"

    db = database.SessionLocal()
    try:
        assert db.query(WorkerWageHistory).filter(WorkerWageHistory.account_id == acc).count() == history_before, \
            "viewing must not create wage-history records"
        assert Decimal(db.get(Worker, future["id"]).daily_wage) == Decimal("600"), "viewing must not write to workers"
    finally:
        db.close()
    assert _wage_rows(future["id"]) == [("2026-01-01", Decimal("600")), ("2026-12-01", Decimal("800"))], \
        "future scheduled change preserved"

    # Payroll is unchanged: November paid at 600, December at 800.
    for d in ("2026-11-30", "2026-12-01"):
        client.post("/api/attendance/batch-save", headers=h, json={"date": d, "records": [{"worker_id": future["id"], "work_units": 1}]})
    nov = next(r for r in client.get("/api/payroll/monthly?year=2026&month=11", headers=h).json()["rows"] if r["worker_id"] == future["id"])
    dec = next(r for r in client.get("/api/payroll/monthly?year=2026&month=12", headers=h).json()["rows"] if r["worker_id"] == future["id"])
    assert (Decimal(nov["gross_earnings"]), Decimal(dec["gross_earnings"])) == (Decimal("600"), Decimal("800"))
    assert client.get("/api/workers?is_active=false", headers=h).json() == []
    print("✔ Workers list / detail: past, same-day and future wage changes shown correctly; a raise that has taken "
          "effect is shown without any database write; future changes and payroll unchanged.")


# --- 3. Reserved MPIN 1234 ------------------------------------------------------------------------------

def _counters(acc_id):
    db = database.SessionLocal()
    try:
        return db.query(LoginAttempt).filter(LoginAttempt.account_id == acc_id).count()
    finally:
        db.close()


def test_change_mpin_rejects_1234():
    acc, h = _new_account("MPIN-RESERVED", mpin="4826")
    r = client.post("/api/auth/change-mpin", headers=h, json={"current_mpin": "4826", "new_mpin": "1234"})
    assert r.status_code == 422, r.status_code
    assert "reserved for the demo account" in str(r.json()["detail"]), r.json()
    r = client.post("/api/auth/change-mpin", headers=h, json={"current_mpin": "4826", "new_mpin": " 1234 "})
    assert r.status_code == 422, "surrounding spaces do not get around the rule"
    assert _counters(acc) == 0, "a rejected new MPIN is not counted as a login attempt"
    db = database.SessionLocal()
    try:
        assert verify_mpin("4826", db.get(AdminSettings, acc).hashed_mpin), "MPIN unchanged after rejection"
    finally:
        db.close()
    assert client.get("/api/auth/verify", headers=h).status_code == 200, "rejection does not revoke the session"

    ok = client.post("/api/auth/change-mpin", headers=h, json={"current_mpin": "4826", "new_mpin": "2580"})
    assert ok.status_code == 200 and ok.json()["device_token"]
    assert client.get("/api/auth/verify", headers=h).status_code == 401, "a real change still revokes old sessions"
    db = database.SessionLocal()
    try:
        assert verify_mpin("2580", db.get(AdminSettings, acc).hashed_mpin)
    finally:
        db.close()
    for bad in ("12a4", "123", "1234567"):
        assert client.post("/api/auth/change-mpin", headers={"Authorization": f"Bearer {ok.json()['access_token']}"},
                           json={"current_mpin": "2580", "new_mpin": bad}).status_code == 422, bad
    print("✔ change-mpin: 1234 rejected with a clear 422 before any MPIN check (no attempt counted, MPIN and session "
          "unchanged); other valid MPINs still change and revoke sessions as before.")


def test_bootstrap_and_recovery_refuse_1234():
    from app.api import auth as auth_module
    from scripts import admin_recovery

    class _NoAdminQuery:
        def filter(self, *_a): return self
        def order_by(self, *_a): return self
        def first(self): return None

    class _EmptyDb:
        """Stands in for a brand-new database with no admin account; any write would fail the test."""
        def query(self, *_a): return _NoAdminQuery()
        def execute(self, *_a, **_k): raise AssertionError("must not lock / create anything")
        def add(self, *_a): raise AssertionError("must not create an admin with MPIN 1234")

    original = settings.ADMIN_MPIN
    try:
        settings.ADMIN_MPIN = "1234"
        assert auth_module._get_or_bootstrap_admin(_EmptyDb()) is None
    finally:
        settings.ADMIN_MPIN = original

    try:
        admin_recovery.validate_mpin("1234")
        raise AssertionError("admin_recovery accepted 1234")
    except SystemExit as exc:
        assert "reserved" in str(exc)
    assert admin_recovery.validate_mpin("2580") == "2580"
    print("✔ Bootstrap from ADMIN_MPIN=1234 creates no admin; admin_recovery reset-mpin refuses 1234.")


def test_existing_mpin_login_and_demo_unchanged():
    from app.services.login_throttle import verify_mpin_with_throttle
    # An account that already has MPIN 1234 (set before this rule) is not changed and can still authenticate.
    acc, _ = _new_account("MPIN-LEGACY-1234", mpin="1234")
    db = database.SessionLocal()
    try:
        verify_mpin_with_throttle(db, db.get(AdminSettings, acc), "1234", "10.9.9.9")  # raises if rejected
        assert verify_mpin("1234", db.get(AdminSettings, acc).hashed_mpin), "existing MPIN left untouched"
    finally:
        db.close()

    demo = client.post("/api/auth/demo-login")
    assert demo.status_code == 200 and demo.json()["is_demo"] is True
    dh = {"Authorization": f"Bearer {demo.json()['access_token']}"}
    assert client.get("/api/auth/verify", headers=dh).json()["is_demo"] is True
    assert client.post("/api/auth/change-mpin", headers=dh, json={"current_mpin": "1234", "new_mpin": "2580"}).status_code == 400, \
        "demo account still cannot set an MPIN"
    print("✔ Existing MPINs are never altered; demo login works and demo still cannot set an MPIN.")


def run():
    print("\n=== India business date, displayed wage, reserved MPIN tests ===")
    tests = [
        test_business_today_conversion,
        test_attendance_default_date_uses_india_date,
        test_dashboard_payroll_analytics_defaults_use_india_date,
        test_wage_change_and_new_worker_start_on_india_date,
        test_workers_list_shows_effective_wage_without_writing,
        test_change_mpin_rejects_1234,
        test_bootstrap_and_recovery_refuse_1234,
        test_existing_mpin_login_and_demo_unchanged,
    ]
    try:
        for t in tests:
            t()
    finally:
        _cleanup()
    print(f"\nALL {len(tests)} INDIA DATE / WAGE DISPLAY / MPIN TESTS PASSED\n")


if __name__ == "__main__":
    run()
