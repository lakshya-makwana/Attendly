"""Synthetic fixtures only; invoke through scripts/materials_local.py."""
from scripts.materials_local import require_isolated_materials_environment
require_isolated_materials_environment()
import json
import unittest
from datetime import date
from decimal import Decimal
from pathlib import Path
from uuid import uuid4
from sqlalchemy import inspect
from app.core.database import Base, engine, SessionLocal
from app.models import AdminSettings, Site, Worker, Attendance, Advance, WorkerWageHistory
from app.core.security import create_access_token
from scripts.migrate_materials import NEW_TABLES, apply


def prepare():
    Base.metadata.create_all(engine, tables=[t for t in Base.metadata.sorted_tables if t.name not in NEW_TABLES])
    with SessionLocal() as db:
        a = AdminSettings(account_type='materials_migration_fixture', is_demo=False, app_title='Synthetic migration fixture')
        db.add(a)
        db.flush()
        w = Worker(account_id=a.id, name='Synthetic worker', daily_wage=Decimal('700'), is_active=True)
        s = Site(account_id=a.id, name='Synthetic existing site', is_active=True)
        db.add_all([w, s])
        db.flush()
        db.add_all([Attendance(account_id=a.id, worker_id=w.id, site_id=s.id, date=date(2026, 10, 1), work_units=Decimal('1')),
                    Advance(account_id=a.id, worker_id=w.id, amount=Decimal('100'), date=date(2026, 10, 1)),
                    WorkerWageHistory(account_id=a.id, worker_id=w.id, daily_wage=Decimal('700'), effective_from=date(2026, 1, 1))])
        db.commit()
    with engine.begin() as conn:
        report = apply(conn)
    Path('/private/tmp/attendly-materials-migration.json').write_text(json.dumps(report, indent=2))
    return report


REPORT = prepare()
from app.main import app
from fastapi.testclient import TestClient
client = TestClient(app)


def account(demo=False):
    with SessionLocal() as db:
        a = AdminSettings(account_type='materials_' + uuid4().hex[:12], is_demo=demo, app_title='Synthetic Materials tests')
        db.add(a)
        db.flush()
        s = Site(account_id=a.id, name='Test site A', is_active=True)
        db.add(s)
        db.commit()
        return a.id, s.id, {'Authorization': 'Bearer ' + create_access_token({'sub': str(a.id), 'account_id': a.id, 'is_demo': demo})}


class FoundationTests(unittest.TestCase):
    def setUp(self):
        self.a, self.site, self.headers = account()
        self.other, self.other_site, self.other_headers = account()

    def test_migration_preserves_existing_business_records_and_reruns(self):
        self.assertTrue(REPORT['preserved'])
        self.assertEqual(REPORT['before'], REPORT['after'])
        for table in ('workers', 'sites', 'attendance', 'advances', 'worker_wage_history', 'admin_settings'):
            self.assertGreater(REPORT['before'][table]['rows'], 0)
        with engine.begin() as conn:
            self.assertTrue(apply(conn)['preserved'])
        self.assertEqual(len(inspect(engine).get_foreign_keys('vendor_payment_allocations')), 5)

    def test_categories_defaults_rename_deactivate_duplicate_and_isolation(self):
        rows = client.get('/api/materials/categories', headers=self.headers).json()
        self.assertEqual({r['name'] for r in rows}, {'Sand', 'Cement', 'Block', 'Adhesive', 'Joining mortar', 'Metal', 'Crush sand'})
        created = client.post('/api/materials/categories', headers=self.headers, json={'name': 'Steel rods'})
        self.assertEqual(created.status_code, 201, created.text)
        duplicate = client.post('/api/materials/categories', headers=self.headers, json={'name': ' STEEL RODS '})
        self.assertEqual(duplicate.status_code, 409)
        cat = rows[0]
        changed = client.put(f"/api/materials/categories/{cat['id']}", headers=self.headers, json={'name': 'Renamed category', 'is_active': False})
        self.assertEqual(changed.status_code, 200, changed.text)
        self.assertEqual(len(client.get('/api/materials/categories', headers=self.headers).json()), 8)
        forbidden = client.put(f"/api/materials/categories/{cat['id']}", headers=self.other_headers, json={'name': 'Hacked'})
        self.assertEqual(forbidden.status_code, 404)

    def test_vendor_create_edit_deactivate_auth_and_isolation(self):
        row = client.post('/api/materials/vendors', headers=self.headers, json={'name': 'Local vendor'} )
        self.assertEqual(row.status_code, 201, row.text)
        vendor = row.json()['id']
        result = client.put(f'/api/materials/vendors/{vendor}', headers=self.headers, json={'name': 'Edited vendor', 'is_active': False})
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(client.get('/api/materials/vendors', headers=self.headers, params={'active_only': True}).json()['rows'], [])
        self.assertEqual(client.get(f'/api/materials/vendors/{vendor}', headers=self.other_headers).status_code, 404)
        self.assertEqual(client.get('/api/materials/vendors').status_code, 401)
        self.assertEqual(client.get(f'/api/materials/vendors/{vendor}', headers=self.headers).status_code, 200)

    def test_vendor_with_multisite_opening_balances_is_atomic_and_idempotent(self):
        key=uuid4().hex
        payload={'name':'Opening vendor','opening_balances':[{'site_id':self.site,'date':'2026-09-01','total':'250','confirmed':True}]}
        self.assertEqual(client.post('/api/materials/vendors',headers=self.headers,json=payload).status_code,422)
        headers={**self.headers,'Idempotency-Key':key}
        first=client.post('/api/materials/vendors',headers=headers,json=payload)
        second=client.post('/api/materials/vendors',headers=headers,json=payload)
        self.assertEqual(first.status_code,201,first.text)
        self.assertEqual(first.json()['id'],second.json()['id'])
        detail=client.get(f"/api/materials/vendors/{first.json()['id']}",headers=self.headers).json()
        self.assertEqual(Decimal(str(detail['summary']['outstanding'])),250)
        bad={**payload,'name':'Must roll back','opening_balances':[{'site_id':self.other_site,'date':'2026-09-01','total':'100','confirmed':True}]}
        result=client.post('/api/materials/vendors',headers={**self.headers,'Idempotency-Key':uuid4().hex},json=bad)
        self.assertEqual(result.status_code,404)
        self.assertEqual(client.get('/api/materials/vendors',headers=self.headers,params={'search':'Must roll back'}).json()['total'],0)


if __name__ == '__main__':
    unittest.main()
