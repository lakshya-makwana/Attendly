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
from scripts.migrate_materials import (
    NEW_TABLES,
    apply,
    fingerprints,
    validate_migration_url,
    verify,
    verify_database_identity,
)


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

    def test_migration_url_ssl_allowlist_and_rejection_rules(self):
        secret_pw = 'SuperSecretTestPass991!'
        accepted, meta = validate_migration_url(
            f'postgres://neon_user:{secret_pw}@ep-example-pool.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require',
            confirm_host='ep-example-pool.ap-southeast-1.aws.neon.tech',
            confirm_database='neondb',
            production_approved=True,
            environ={},
        )
        self.assertEqual(accepted.drivername, 'postgresql')
        self.assertEqual(meta['sslmode'], 'require')
        self.assertEqual(meta['channel_binding'], 'require')

        accepted_verify, _ = validate_migration_url(
            f'postgresql://neon_user:{secret_pw}@ep-example.aws.neon.tech/neondb?sslmode=verify-full&channel_binding=prefer',
            confirm_host='ep-example.aws.neon.tech',
            confirm_database='neondb',
            production_approved=True,
            environ={},
        )
        self.assertEqual(accepted_verify.query.get('sslmode'), 'verify-full')

        local_ok, _ = validate_migration_url(
            'postgresql://attendly_local@127.0.0.1:55439/attendly_materials_test',
            confirm_host='127.0.0.1',
            confirm_database='attendly_materials_test',
            production_approved=False,
            environ={},
        )
        self.assertEqual(local_ok.host, '127.0.0.1')

        rejected_cases = [
            ('postgresql://u:p@ep-example.aws.neon.tech/neondb?sslmode=require', 'ep-example.aws.neon.tech', 'neondb', False, {}),
            ('postgresql://u:p@ep-example.aws.neon.tech/neondb', 'ep-example.aws.neon.tech', 'neondb', True, {}),
            (f'postgresql://u:{secret_pw}@ep-example.aws.neon.tech/neondb?sslmode=disable', 'ep-example.aws.neon.tech', 'neondb', True, {}),
            (f'postgresql://u:{secret_pw}@ep-example.aws.neon.tech/neondb?sslmode=prefer', 'ep-example.aws.neon.tech', 'neondb', True, {}),
            (f'postgresql://u:{secret_pw}@ep-example.aws.neon.tech/neondb?sslmode=require&channel_binding=disable', 'ep-example.aws.neon.tech', 'neondb', True, {}),
            (f'postgresql://u:{secret_pw}@ep-example.aws.neon.tech/neondb?sslmode=require&host=evil.example.com', 'ep-example.aws.neon.tech', 'neondb', True, {}),
            (f'postgresql://u:{secret_pw}@ep-example.aws.neon.tech/neondb?sslmode=require&port=6432', 'ep-example.aws.neon.tech', 'neondb', True, {}),
            (f'postgresql://u:{secret_pw}@ep-example.aws.neon.tech/neondb?sslmode=require&service=prod', 'ep-example.aws.neon.tech', 'neondb', True, {}),
            (f'postgresql://u:{secret_pw}@ep-example.aws.neon.tech/neondb?sslmode=require&options=endpoint%3Dep-x', 'ep-example.aws.neon.tech', 'neondb', True, {}),
            (f'postgresql://u:{secret_pw}@ep-example.aws.neon.tech/neondb?sslmode=require&unknown_param=1', 'ep-example.aws.neon.tech', 'neondb', True, {}),
            (f'postgresql://u:{secret_pw}@ep-example.aws.neon.tech/neondb?sslmode=require&sslmode=disable', 'ep-example.aws.neon.tech', 'neondb', True, {}),
            ('postgresql://attendly_local@127.0.0.1:55439/attendly_materials_test', '127.0.0.1', 'attendly_materials_test', False, {'PGHOST': 'evil.com'}),
            ('postgresql://attendly_local@127.0.0.1:55439/attendly_materials_test', '127.0.0.1', 'attendly_materials_test', False, {'PGSSLMODE': 'disable'}),
            (f'postgresql://u:{secret_pw}@ep-example.aws.neon.tech/neondb?sslmode=require', 'other.host', 'neondb', True, {}),
        ]
        for raw, c_host, c_db, approved, env in rejected_cases:
            with self.assertRaises(SystemExit) as ctx:
                validate_migration_url(raw, c_host, c_db, production_approved=approved, environ=env)
            self.assertNotIn(secret_pw, str(ctx.exception))

    def test_migration_repeatable_read_snapshot_and_fingerprint_sensitivity(self):
        import psycopg2
        from sqlalchemy import text
        with engine.connect().execution_options(isolation_level='REPEATABLE READ') as conn:
            with conn.begin():
                identity = verify_database_identity(conn, engine.url.database)
                self.assertEqual(identity['database'], engine.url.database)
                before = fingerprints(conn)
                # Concurrent committed write on an unrelated site must not poison the snapshot
                c2 = psycopg2.connect(str(engine.url))
                c2.autocommit = True
                try:
                    with c2.cursor() as cur:
                        cur.execute(
                            'INSERT INTO sites (account_id, name, is_active) VALUES (%s, %s, true)',
                            (self.a, f'Concurrent site {uuid4().hex[:6]}'),
                        )
                finally:
                    c2.close()
                result = apply(conn)
                self.assertTrue(result['preserved'])
                self.assertEqual(before, result['after'])
                self.assertEqual(set(result['schema_summary']), set(NEW_TABLES))
                self.assertGreaterEqual(result['schema_summary']['vendor_payment_allocations']['foreign_keys'], 5)
                self.assertGreaterEqual(result['schema_summary']['material_purchases']['check_constraints'], 2)

        # Verify SHA-256 fingerprint detects equal-row-count mutations before commit
        with SessionLocal() as db:
            row = db.query(Site).filter_by(id=self.site).one()
            original_name = row.name
        with engine.connect().execution_options(isolation_level='REPEATABLE READ') as conn:
            with conn.begin():
                fp_before = fingerprints(conn)
                conn.execute(text('UPDATE sites SET name = :n WHERE id = :id'), {'n': 'Mutated name', 'id': self.site})
                fp_after = fingerprints(conn)
                self.assertEqual(fp_before['sites']['rows'], fp_after['sites']['rows'])
                self.assertNotEqual(fp_before['sites']['sha256'], fp_after['sites']['sha256'])
                conn.rollback()
        with SessionLocal() as db:
            self.assertEqual(db.query(Site).filter_by(id=self.site).one().name, original_name)
        with engine.connect() as conn:
            verify(conn)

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
