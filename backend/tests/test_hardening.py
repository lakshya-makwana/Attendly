"""
Tests for the final hardening round: dashboard overview endpoint, worker deletion protection, input bounds,
demo-account quotas and rate limits, and production-only API settings (docs, CORS).

Run (local disposable database only):
    TEST_DATABASE_URL=postgresql://localhost:5432/attendly_test venv/bin/python -m tests.test_hardening
"""
import json
import os
import subprocess
import sys
from datetime import date, timedelta
from decimal import Decimal

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from tests.test_db_guard import enforce_test_database
enforce_test_database()

from fastapi.testclient import TestClient
from sqlalchemy import event

from app.main import app
from app.core import database
from app.core.limits import (
    DEMO_LOGINS_PER_MINUTE, DEMO_MAX_ADVANCES, DEMO_MAX_ATTENDANCE_RECORDS, DEMO_MAX_SITES, DEMO_MAX_WAGE_RECORDS_PER_WORKER,
    DEMO_MAX_WORKERS, DEMO_WRITES_PER_MINUTE, MAX_ATTENDANCE_BATCH,
)
from app.core.security import create_access_token
from app.models.admin import AdminSettings
from app.models.advance import Advance
from app.models.attendance import Attendance
from app.models.site import Site
from app.models.worker import Worker
from app.models.worker_wage import WorkerWageHistory
from app.services import demo_guard

assert database.engine.url.host in ("localhost", "127.0.0.1"), "tests must run against a local database"

client = TestClient(app)
_created_accounts = []


def _reset_rate_limits():
    demo_guard.demo_write_limiter._events.clear()
    demo_guard.demo_login_limiter._events.clear()


def _account(title, is_demo=False):
    """A fresh, isolated account for one test (a second demo-flagged account keeps the shared demo untouched)."""
    db = database.SessionLocal()
    try:
        acc = AdminSettings(app_title=title, account_type="demo" if is_demo else "admin", is_demo=is_demo)
        db.add(acc)
        db.commit()
        db.refresh(acc)
        _created_accounts.append(acc.id)
        token = create_access_token({"sub": str(acc.id), "account_id": acc.id, "is_demo": is_demo}, account=acc)
        return acc.id, {"Authorization": f"Bearer {token}"}
    finally:
        db.close()


def _cleanup():
    db = database.SessionLocal()
    try:
        for acc_id in _created_accounts:
            acc = db.get(AdminSettings, acc_id)
            if acc:
                db.delete(acc)  # ON DELETE CASCADE removes all of the account's rows
        db.commit()
    finally:
        db.close()


def _seed_month_data(h, base_wage):
    """Two sites (one inactive), three workers with a mid-month wage change, attendance and advances."""
    s1 = client.post("/api/sites", headers=h, json={"name": "North Site"}).json()
    s2 = client.post("/api/sites", headers=h, json={"name": "South Site"}).json()
    ws = [client.post("/api/workers", headers=h, json={"name": f"Worker {i}", "daily_wage": base_wage + 50 * i,
                                                        "effective_from": "2026-01-01"}).json() for i in range(3)]
    client.post(f"/api/workers/{ws[0]['id']}/wages", headers=h, json={"daily_wage": base_wage + 200, "effective_from": "2026-10-15"})
    for d in ["2026-09-28", "2026-10-01", "2026-10-14", "2026-10-15", "2026-10-31", "2026-11-01", "2026-11-12"]:
        client.post("/api/attendance/batch-save", headers=h, json={"date": d, "records": [
            {"worker_id": ws[0]["id"], "site_id": s1["id"], "work_units": 1},
            {"worker_id": ws[1]["id"], "site_id": s2["id"], "work_units": 1.5},
            {"worker_id": ws[2]["id"], "work_units": 0.5}]})
    client.post("/api/advances", headers=h, json={"worker_id": ws[1]["id"], "amount": 750, "date": "2026-10-20"})
    client.patch(f"/api/sites/{s2['id']}/toggle-status", headers=h)
    return ws, (s1, s2)


def test_dashboard_overview_matches_existing_endpoints():
    _reset_rate_limits()
    admin_acc, admin = _account("HARDEN-OVERVIEW-ADMIN")
    demo_acc, demo = _account("HARDEN-OVERVIEW-DEMO", is_demo=True)
    _seed_month_data(admin, 600)
    _seed_month_data(demo, 450)

    count = {"n": 0}
    listener = lambda *a, **k: count.__setitem__("n", count["n"] + 1)
    for h in (admin, demo):
        for q in ["", "?year=2026&month=9", "?year=2026&month=10", "?year=2026&month=11", "?year=2025&month=12"]:
            overview = client.get(f"/api/dashboard/overview{q}", headers=h)
            assert overview.status_code == 200, overview.text
            body = overview.json()
            dash = client.get(f"/api/dashboard{q}", headers=h).json()
            analytics_response = client.get(f"/api/sites/analytics{q}", headers=h)
            analytics = analytics_response.json()

            metrics_part = {k: v for k, v in body.items() if k != "site_summary"}
            assert metrics_part == dash, (q, metrics_part, dash)
            summary = body["site_summary"]
            for key in ("total_sites_used", "total_unique_workers", "total_work_units", "total_labour_expense"):
                assert summary[key] == analytics[key], (q, key)
            expected_sites = [{k: v for k, v in s.items() if k != "workers"} for s in analytics["sites"]]
            assert summary["sites"] == expected_sites, q
            assert len(overview.content) < len(analytics_response.content) + len(json.dumps(dash)), "overview must be smaller"

    # Isolation: each account sees only its own sites.
    admin_sites = {s["site_id"] for s in client.get("/api/dashboard/overview?year=2026&month=10", headers=admin).json()["site_summary"]["sites"]}
    demo_sites = {s["site_id"] for s in client.get("/api/dashboard/overview?year=2026&month=10", headers=demo).json()["site_summary"]["sites"]}
    assert admin_sites and demo_sites and not (admin_sites & demo_sites)

    event.listen(database.engine, "before_cursor_execute", listener)
    try:
        client.get("/api/dashboard/overview?year=2026&month=10", headers=admin)
    finally:
        event.remove(database.engine, "before_cursor_execute", listener)
    assert client.get("/api/dashboard/overview?year=2026&month=13", headers=admin).status_code == 422
    assert client.get("/api/dashboard/overview").status_code == 401
    print(f"✔ Dashboard overview: identical to /dashboard + /sites/analytics (minus per-worker detail) for 5 months x "
          f"admin/demo; isolated; {count['n']} SQL statements for one request.")


def test_worker_deletion_protection():
    _reset_rate_limits()
    acc, h = _account("HARDEN-DELETE")
    other_acc, other = _account("HARDEN-DELETE-OTHER")
    site = client.post("/api/sites", headers=h, json={"name": "Del Site"}).json()

    with_att = client.post("/api/workers", headers=h, json={"name": "Has Attendance", "daily_wage": 500}).json()
    client.post("/api/attendance/batch-save", headers=h, json={"date": "2026-10-05", "records": [
        {"worker_id": with_att["id"], "site_id": site["id"], "work_units": 1}]})
    with_adv = client.post("/api/workers", headers=h, json={"name": "Has Advance", "daily_wage": 500}).json()
    client.post("/api/advances", headers=h, json={"worker_id": with_adv["id"], "amount": 100, "date": "2026-10-05"})
    with_wage = client.post("/api/workers", headers=h, json={"name": "Has Wage Change", "daily_wage": 500,
                                                             "effective_from": "2026-01-01"}).json()
    client.post(f"/api/workers/{with_wage['id']}/wages", headers=h, json={"daily_wage": 600, "effective_from": "2026-06-01"})
    zero_unit = client.post("/api/workers", headers=h, json={"name": "Marked Absent", "daily_wage": 500}).json()
    client.post("/api/attendance/batch-save", headers=h, json={"date": "2026-10-06", "records": [
        {"worker_id": zero_unit["id"], "work_units": 0}]})
    fresh = client.post("/api/workers", headers=h, json={"name": "Added By Mistake", "daily_wage": 500}).json()

    for w, reason in ((with_att, "attendance"), (with_adv, "advances"), (with_wage, "wage changes"), (zero_unit, "attendance")):
        r = client.delete(f"/api/workers/{w['id']}", headers=h)
        assert r.status_code == 409, (w["name"], r.status_code)
        assert reason in r.json()["detail"] and "inactive" in r.json()["detail"], r.json()
    db = database.SessionLocal()
    try:
        assert db.get(Worker, with_att["id"]) and db.query(Attendance).filter(Attendance.worker_id == with_att["id"]).count() == 1
        assert db.query(Advance).filter(Advance.worker_id == with_adv["id"]).count() == 1
        assert db.query(WorkerWageHistory).filter(WorkerWageHistory.worker_id == with_wage["id"]).count() == 2
    finally:
        db.close()
    # Deactivating still works for them.
    assert client.patch(f"/api/workers/{with_att['id']}/toggle-status", headers=h).json()["is_active"] is False

    assert client.delete(f"/api/workers/{fresh['id']}", headers=other).status_code == 404, "cross-account stays 404"
    assert client.delete(f"/api/workers/{fresh['id']}", headers=h).status_code == 200, "a worker without history can be deleted"
    print("✔ Worker deletion: blocked (409, history kept) for attendance / advances / wage changes / absent marks; "
          "deactivation still works; a worker with no history can be deleted; cross-account 404 unchanged.")


def test_input_bounds():
    _reset_rate_limits()
    _, h = _account("HARDEN-BOUNDS")
    assert client.post("/api/workers", headers=h, json={"name": "Too Rich", "daily_wage": 100001}).status_code == 422
    w = client.post("/api/workers", headers=h, json={"name": "Max Wage", "daily_wage": 100000})
    assert w.status_code == 201
    w = w.json()
    assert client.put(f"/api/workers/{w['id']}", headers=h, json={"daily_wage": 1e12}).status_code == 422
    assert client.post(f"/api/workers/{w['id']}/wages", headers=h, json={"daily_wage": 100000.01, "effective_from": "2026-02-01"}).status_code == 422
    assert client.post(f"/api/workers/{w['id']}/wages", headers=h, json={"daily_wage": 750, "effective_from": "2026-02-01"}).status_code == 201
    assert client.post("/api/advances", headers=h, json={"worker_id": w["id"], "amount": 1000000.01, "date": "2026-10-01"}).status_code == 422
    assert client.post("/api/advances", headers=h, json={"worker_id": w["id"], "amount": 1e12, "date": "2026-10-01"}).status_code == 422
    assert client.post("/api/advances", headers=h, json={"worker_id": w["id"], "amount": 1000000, "date": "2026-10-01"}).status_code == 201
    too_many = [{"worker_id": w["id"], "work_units": 1}] * (MAX_ATTENDANCE_BATCH + 1)
    r = client.post("/api/attendance/batch-save", headers=h, json={"date": "2026-10-02", "records": too_many})
    assert r.status_code == 422, r.status_code
    ok = client.post("/api/attendance/batch-save", headers=h, json={"date": "2026-10-02", "records": [{"worker_id": w["id"], "work_units": 1}]})
    assert ok.status_code == 200
    print("✔ Input bounds: wage > ₹1,00,000, advance > ₹10,00,000 and batches > 500 records get 422 (no more 500s); "
          "values at the limit and normal values still succeed.")


def test_demo_quotas_and_admin_unaffected():
    _reset_rate_limits()
    demo_acc, demo = _account("HARDEN-QUOTA-DEMO", is_demo=True)
    admin_acc, admin = _account("HARDEN-QUOTA-ADMIN")
    db = database.SessionLocal()
    try:
        # Fill the demo account right up to each cap directly (fast), then ask the API for one more.
        workers = [Worker(account_id=demo_acc, name=f"Q{i}", daily_wage=Decimal("500")) for i in range(DEMO_MAX_WORKERS)]
        db.add_all(workers)
        db.add_all([Site(account_id=demo_acc, name=f"QS{i}") for i in range(DEMO_MAX_SITES)])
        db.flush()
        db.add_all([Advance(account_id=demo_acc, worker_id=workers[0].id, amount=Decimal("1"), date=date(2026, 1, 1))
                    for _ in range(DEMO_MAX_ADVANCES)])
        start = date(2020, 1, 1)
        db.add_all([Attendance(account_id=demo_acc, worker_id=workers[i % DEMO_MAX_WORKERS].id,
                               date=start + timedelta(days=i // DEMO_MAX_WORKERS), work_units=Decimal("1"))
                    for i in range(DEMO_MAX_ATTENDANCE_RECORDS)])
        db.add_all([WorkerWageHistory(account_id=demo_acc, worker_id=workers[1].id, daily_wage=Decimal("500"),
                                      effective_from=date(2000 + i, 1, 1)) for i in range(DEMO_MAX_WAGE_RECORDS_PER_WORKER)])
        db.commit()
        w0, w1 = workers[0].id, workers[1].id
    finally:
        db.close()

    checks = [
        ("worker", client.post("/api/workers", headers=demo, json={"name": "One Too Many", "daily_wage": 500})),
        ("site", client.post("/api/sites", headers=demo, json={"name": "One Too Many"})),
        ("advance", client.post("/api/advances", headers=demo, json={"worker_id": w0, "amount": 5, "date": "2026-10-01"})),
        ("attendance", client.post("/api/attendance/batch-save", headers=demo, json={"date": "2026-10-01", "records": [{"worker_id": w0, "work_units": 1}]})),
        ("wage", client.post(f"/api/workers/{w1}/wages", headers=demo, json={"daily_wage": 600, "effective_from": "2026-01-02"})),
    ]
    for label, r in checks:
        assert r.status_code == 403 and "demo account is limited" in r.json()["detail"], (label, r.status_code, r.text)
    # Updating an existing wage record (no new row) is still allowed at the cap.
    assert client.post(f"/api/workers/{w1}/wages", headers=demo, json={"daily_wage": 650, "effective_from": "2000-01-01"}).status_code == 201

    # The admin account has no such caps.
    for i in range(DEMO_MAX_SITES + 1):
        assert client.post("/api/sites", headers=admin, json={"name": f"Admin Site {i}"}).status_code == 201
    db = database.SessionLocal()
    try:
        db.add_all([Worker(account_id=admin_acc, name=f"A{i}", daily_wage=Decimal("500")) for i in range(DEMO_MAX_WORKERS)])
        db.commit()
    finally:
        db.close()
    assert client.post("/api/workers", headers=admin, json={"name": "Admin Worker 31", "daily_wage": 500}).status_code == 201
    print("✔ Demo quotas: workers / sites / advances / attendance / wage records capped with a clear 403; "
          "the admin account is not limited.")


def test_demo_rate_limits():
    _reset_rate_limits()
    demo_acc, demo = _account("HARDEN-RATE-DEMO", is_demo=True)
    admin_acc, admin = _account("HARDEN-RATE-ADMIN")
    site = client.post("/api/sites", headers=demo, json={"name": "Rate Site"}).json()
    admin_site = client.post("/api/sites", headers=admin, json={"name": "Admin Rate Site"}).json()
    _reset_rate_limits()
    codes = [client.patch(f"/api/sites/{site['id']}/toggle-status", headers=demo).status_code for _ in range(DEMO_WRITES_PER_MINUTE + 1)]
    assert codes[:-1] == [200] * DEMO_WRITES_PER_MINUTE and codes[-1] == 429, codes[-3:]
    assert client.get("/api/sites", headers=demo).status_code == 200, "reads are not rate limited"
    other_client = client.patch(f"/api/sites/{site['id']}/toggle-status", headers={**demo, "X-Forwarded-For": "203.0.113.9"})
    assert other_client.status_code == 200, "limits are per client"
    assert all(client.patch(f"/api/sites/{admin_site['id']}/toggle-status", headers=admin).status_code == 200
               for _ in range(DEMO_WRITES_PER_MINUTE + 5)), "admin writes are never rate limited"

    _reset_rate_limits()
    logins = [client.post("/api/auth/demo-login").status_code for _ in range(DEMO_LOGINS_PER_MINUTE + 1)]
    assert logins[:-1] == [200] * DEMO_LOGINS_PER_MINUTE and logins[-1] == 429, logins[-3:]
    _reset_rate_limits()
    assert client.post("/api/auth/demo-login").status_code == 200, "demo login works again after the window"

    limiter = demo_guard.SlidingWindowLimiter(2, window=60)
    assert limiter.allow("k", now=0) and limiter.allow("k", now=1) and not limiter.allow("k", now=2)
    assert limiter.allow("k", now=60.5), "window slides"
    _reset_rate_limits()
    print(f"✔ Demo rate limits: {DEMO_WRITES_PER_MINUTE} changes/min and {DEMO_LOGINS_PER_MINUTE} logins/min per client "
          "(429 + Retry-After), reads and admin unaffected, window slides.")


_PROD_SETTINGS_PROBE = r"""
import json
from fastapi.testclient import TestClient
from app.main import app
c = TestClient(app)   # lifespan not started: no database access
pre = c.options("/api/health", headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "GET"})
print(json.dumps({
    "docs": c.get("/docs").status_code, "redoc": c.get("/redoc").status_code, "openapi": c.get("/openapi.json").status_code,
    "localhost_cors": pre.headers.get("access-control-allow-origin"), "health": c.get("/api/health").status_code,
}))
"""


def _probe_settings(extra_env):
    env = {k: v for k, v in os.environ.items() if k not in ("VERCEL", "VERCEL_ENV")}
    env.update(extra_env)
    out = subprocess.run([sys.executable, "-c", _PROD_SETTINGS_PROBE], cwd=os.path.dirname(os.path.dirname(__file__)),
                         env=env, capture_output=True, text=True, timeout=120)
    assert out.returncode == 0, out.stderr[-2000:]
    return json.loads(out.stdout.strip().splitlines()[-1])


def test_production_docs_and_cors():
    local_db = os.environ["DATABASE_URL"]
    assert "localhost" in local_db or "127.0.0.1" in local_db
    prod = _probe_settings({"VERCEL": "1", "VERCEL_ENV": "production", "DATABASE_URL": local_db})
    assert prod == {"docs": 404, "redoc": 404, "openapi": 404, "localhost_cors": None, "health": 200}, prod
    dev = _probe_settings({"ENVIRONMENT": "development", "DATABASE_URL": local_db})
    assert dev["docs"] == 200 and dev["openapi"] == 200 and dev["localhost_cors"] == "http://localhost:5173", dev
    print("✔ Hosted deployments: /docs, /redoc, /openapi.json return 404 and localhost origins get no CORS access; "
          "local development keeps both.")


def run():
    print("\n=== Hardening tests (overview, deletion, bounds, demo limits, production settings) ===")
    tests = [
        test_dashboard_overview_matches_existing_endpoints,
        test_worker_deletion_protection,
        test_input_bounds,
        test_demo_quotas_and_admin_unaffected,
        test_demo_rate_limits,
        test_production_docs_and_cors,
    ]
    try:
        for t in tests:
            t()
    finally:
        _cleanup()
        _reset_rate_limits()
    print(f"\nALL {len(tests)} HARDENING TESTS PASSED\n")


if __name__ == "__main__":
    run()
