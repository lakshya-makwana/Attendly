"""
Regression tests for the November 2026 audit fixes.

Run (local disposable database only):
    TEST_DATABASE_URL=postgresql://localhost:5432/attendly_test venv/bin/python -m tests.test_audit_regressions
"""
import os
import sys
from datetime import date
from decimal import Decimal

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from tests.test_db_guard import enforce_test_database
enforce_test_database()

import datetime as real_datetime

from fastapi.testclient import TestClient
from sqlalchemy import event

import app.api.workers as workers_api
from app.main import app
from app.core import database
from app.core.security import create_access_token
from app.models.admin import AdminSettings
from app.models.attendance import Attendance
from app.models.site import Site
from app.models.worker import Worker
from app.models.worker_wage import WorkerWageHistory

client = TestClient(app, raise_server_exceptions=False)
_created_accounts = []


def _new_account(title):
    db = database.SessionLocal()
    try:
        acc = AdminSettings(app_title=title, account_type="admin", is_demo=False)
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
                db.delete(acc)  # ON DELETE CASCADE removes the account's workers, sites, attendance, advances
        db.commit()
    finally:
        db.close()


def test_invalid_month_and_year_return_422_not_500():
    _, h = _new_account("AUDIT-VALIDATION")
    for url in [
        "/api/payroll/monthly?year=2026&month=13",
        "/api/payroll/monthly?year=2026&month=0",
        "/api/payroll/monthly?year=99999&month=1",
        "/api/sites/analytics?year=2026&month=13",
        "/api/sites/analytics?year=1999&month=5",
    ]:
        r = client.get(url, headers=h)
        assert r.status_code == 422, (url, r.status_code)
    for url in ["/api/payroll/monthly?year=2026&month=12", "/api/payroll/monthly",
                "/api/sites/analytics?year=2026&month=1", "/api/sites/analytics"]:
        assert client.get(url, headers=h).status_code == 200, url
    print("✔ Out-of-range month/year rejected with 422; valid and default requests still 200.")


def test_overlong_text_returns_422_not_500():
    acc_id, h = _new_account("AUDIT-TEXT")
    worker = client.post("/api/workers", headers=h, json={"name": "Text Worker", "daily_wage": 500}).json()
    site = client.post("/api/sites", headers=h, json={"name": "Text Site"}).json()

    r = client.post("/api/attendance/batch-save", headers=h, json={"date": "2026-03-02", "records": [
        {"worker_id": worker["id"], "site_id": site["id"], "work_units": 1, "notes": "x" * 256}]})
    assert r.status_code == 422, r.status_code
    r = client.post("/api/attendance/batch-save", headers=h, json={"date": "2026-03-02", "records": [
        {"worker_id": worker["id"], "site_id": site["id"], "work_units": 1, "notes": "x" * 255}]})
    assert r.status_code == 200, "a 255-character note (the column size) is still accepted"

    assert client.put(f"/api/workers/{worker['id']}", headers=h, json={"phone": "9" * 31}).status_code == 422
    assert client.put(f"/api/workers/{worker['id']}", headers=h, json={"phone": "9" * 30}).status_code == 200
    assert client.put(f"/api/sites/{site['id']}", headers=h, json={"address": "a" * 256}).status_code == 422
    assert client.put(f"/api/sites/{site['id']}", headers=h, json={"address": "a" * 255}).status_code == 200
    print("✔ Over-long notes / phone / address rejected with 422; values that fit the columns still accepted.")


def test_site_analytics_query_count_does_not_grow_with_workers():
    acc_id, h = _new_account("AUDIT-N+1")
    db = database.SessionLocal()
    try:
        site = Site(account_id=acc_id, name="Big Site", is_active=True)
        db.add(site)
        db.flush()
        for i in range(12):
            w = Worker(account_id=acc_id, name=f"N1 Worker {i:02d}", daily_wage=Decimal("500"), is_active=True)
            db.add(w)
            db.flush()
            db.add(WorkerWageHistory(account_id=acc_id, worker_id=w.id, daily_wage=Decimal("500"),
                                     effective_from=date(2026, 1, 1)))
            db.add(Attendance(account_id=acc_id, worker_id=w.id, site_id=site.id, date=date(2026, 4, 3),
                              work_units=Decimal("1.0")))
        db.commit()
    finally:
        db.close()

    count = {"n": 0}

    def _count(*_args, **_kwargs):
        count["n"] += 1

    event.listen(database.engine, "before_cursor_execute", _count)
    try:
        r = client.get("/api/sites/analytics?year=2026&month=4", headers=h)
    finally:
        event.remove(database.engine, "before_cursor_execute", _count)
    assert r.status_code == 200
    body = r.json()
    assert body["total_unique_workers"] == 12
    assert Decimal(body["total_labour_expense"]) == Decimal("6000")
    names = {w["worker_name"] for w in body["sites"][0]["workers"]}
    assert len(names) == 12 and all(n.startswith("N1 Worker") for n in names)
    # session + sites + attendance(with workers) + wages (+ pool pre-ping); was 1 extra query per worker before
    assert count["n"] <= 6, f"site analytics issued {count['n']} queries for 12 workers"
    print(f"✔ Site analytics: {count['n']} queries for 12 workers (no per-worker lazy loading).")


def test_editing_worker_without_wage_keeps_scheduled_raise():
    """
    The Workers edit form now omits daily_wage when it was not changed. This pins the backend side of that
    contract: a PUT without daily_wage must not touch wage history, so a scheduled raise survives.
    """
    acc_id, h = _new_account("AUDIT-RAISE")
    w = client.post("/api/workers", headers=h,
                    json={"name": "Raise Worker", "daily_wage": 600, "effective_from": "2026-01-01"}).json()
    client.post(f"/api/workers/{w['id']}/wages", headers=h, json={"daily_wage": 700, "effective_from": "2099-01-10"})

    original_today = workers_api.business_today
    workers_api.business_today = lambda: real_datetime.date(2099, 1, 20)  # the scheduled raise is now in effect
    try:
        r = client.put(f"/api/workers/{w['id']}", headers=h, json={"name": "Raise Worker", "phone": "9876500000"})
        assert r.status_code == 200
    finally:
        workers_api.business_today = original_today

    history = client.get(f"/api/workers/{w['id']}/wages", headers=h).json()
    assert [(x["effective_from"], Decimal(x["daily_wage"])) for x in history] == [
        ("2099-01-10", Decimal("700")), ("2026-01-01", Decimal("600"))], history

    client.post("/api/attendance/batch-save", headers=h,
                json={"date": "2099-01-21", "records": [{"worker_id": w["id"], "work_units": 1}]})
    row = client.get("/api/payroll/monthly?year=2099&month=1", headers=h)
    # year 2099 is inside the accepted 2000-2100 range
    assert row.status_code == 200
    assert Decimal(row.json()["rows"][0]["gross_earnings"]) == Decimal("700")
    print("✔ Editing name/phone without daily_wage leaves wage history and the scheduled raise intact.")


def run():
    print("\n=== Audit regression tests ===")
    tests = [
        test_invalid_month_and_year_return_422_not_500,
        test_overlong_text_returns_422_not_500,
        test_site_analytics_query_count_does_not_grow_with_workers,
        test_editing_worker_without_wage_keeps_scheduled_raise,
    ]
    try:
        for t in tests:
            t()
    finally:
        _cleanup()
    print(f"\nALL {len(tests)} AUDIT REGRESSION TESTS PASSED\n")


if __name__ == "__main__":
    run()
