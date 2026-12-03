import unittest
from datetime import date
from decimal import Decimal
from unittest.mock import patch
from tests.test_materials_accounting import AccountingTests
from tests.test_materials_foundation import client, account
from app.core.database import SessionLocal
from app.models import Worker, Attendance, WorkerWageHistory
from app.models.materials import Vendor, MaterialCategory, MaterialPurchase, VendorPaymentAllocation
from app.services import materials as ledger
from app.services.material_reports import report_data
from sqlalchemy.exc import IntegrityError


class ReportingTests(AccountingTests):
    # Reuse the end-to-end fixture helpers and all accounting regressions.
    def test_dashboard_analytics_reports_no_duplicate_invoice_or_payment_totals(self):
        purchase=self.purchase(items=[dict(category_id=self.category,quantity='2',unit='Bags',rate='100'),
                                      dict(category_id=self.category,quantity='3',unit='Pieces',rate='50')],transport='10',discount='5')
        self.purchase(site_id=self.site_b)
        self.payment('200',date='2026-11-01')
        self.post('/openings',dict(vendor_id=self.vendor,site_id=self.site,date='2026-09-01',total='1000',confirmed=True))
        with SessionLocal() as db:
            w=Worker(account_id=self.account,name='Report worker',daily_wage=Decimal('700'),is_active=True)
            db.add(w);db.flush()
            db.add(WorkerWageHistory(account_id=self.account,worker_id=w.id,daily_wage=Decimal('700'),effective_from=date(2026,1,1)))
            db.add(Attendance(account_id=self.account,worker_id=w.id,site_id=self.site,date=date(2026,10,1),work_units=Decimal('1.5')))
            db.commit()
        dash=client.get('/api/dashboard/overview',headers=self.headers,params={'year':2026,'month':10})
        self.assertEqual(dash.status_code,200,dash.text)
        d=dash.json()
        self.assertEqual(Decimal(d['current_month_material_expenses']),455)
        self.assertEqual(Decimal(d['current_vendor_outstanding']),1255)
        self.assertEqual(Decimal(d['current_month_gross']),1050)
        analytics=client.get('/api/sites/analytics',headers=self.headers,params={'year':2026,'month':10}).json()
        self.assertEqual(Decimal(analytics['material_expenses']),455)
        self.assertEqual(Decimal(analytics['combined_expenses']),1505)
        site=next(s for s in analytics['sites'] if s['site_id']==self.site)
        self.assertEqual(Decimal(site['material_expenses']),355)
        self.assertEqual(sum(Decimal(str(c['amount'])) for c in site['material_categories']),350)
        self.assertEqual(sum(Decimal(str(v['amount'])) for v in site['material_vendors']),355)
        report=client.get('/api/materials/reports',headers=self.headers,params={'start':'2026-10-01','end':'2026-10-31','site_id':self.site})
        self.assertEqual(report.status_code,200,report.text)
        r=report.json()
        self.assertEqual(Decimal(str(r['opening_outstanding'])),1000)
        self.assertEqual(Decimal(str(r['closing_outstanding'])),1355)
        self.assertEqual(Decimal(str(r['combined_expenses'])),1405)
        self.assertEqual(len(r['purchases']),1)
        self.assertEqual(len(r['purchases'][0]['items']),2)

    def test_statement_later_reversals_and_cancellations_reconcile(self):
        p=self.purchase()
        pay=self.payment('60',date='2026-11-01')
        self.post(f"/payments/{pay['id']}/reverse",dict(confirmed=True,reason='Wrong financial entry'))
        self.post(f"/purchases/{p['id']}/correct",dict(confirmed=True,reason='Wrong purchase entry'))
        for start,end,opening,closing in [('2026-10-01','2026-10-31',0,100),('2026-11-01','2026-11-30',100,40),('2026-12-01','2026-12-31',40,0)]:
            response=client.get('/api/materials/reports',headers=self.headers,params={'start':start,'end':end,'vendor_id':self.vendor})
            self.assertEqual(response.status_code,200,response.text)
            r=response.json()
            self.assertEqual(Decimal(str(r['opening_outstanding'])),opening)
            self.assertEqual(Decimal(str(r['closing_outstanding'])),closing)
        self.assertEqual(Decimal(str(r['payments_made'])),-60)
        self.assertEqual(Decimal(str(r['material_expenses'])),-100)

    def test_reports_auth_nested_isolation_and_date_range(self):
        self.purchase()
        self.assertEqual(client.get('/api/materials/reports').status_code,401)
        self.assertEqual(client.get('/api/materials/reports',headers=self.other_headers,params={'vendor_id':self.vendor}).status_code,404)
        self.assertEqual(client.get('/api/materials/reports',headers=self.headers,params={'site_id':self.other_site}).status_code,404)
        self.assertEqual(client.get('/api/materials/reports',headers=self.headers,params={'start':'2026-11-01','end':'2026-10-01'}).status_code,400)

    def test_demo_quotas_and_admin_untouched(self):
        demo_id,_,demo_headers=account(True)
        with SessionLocal() as db:
            db.add_all([Vendor(account_id=demo_id,name=f'Demo vendor {n}') for n in range(50)]);db.commit()
        response=client.post('/api/materials/vendors',headers=demo_headers,json={'name':'Excess demo vendor'})
        self.assertEqual(response.status_code,403,response.text)
        self.assertEqual(client.post('/api/materials/vendors',headers=self.headers,json={'name':'Admin unaffected'}).status_code,201)
        self.assertEqual(client.get('/api/materials/vendors',headers=demo_headers).json()['current_outstanding'],0)

    def test_database_rejects_cross_account_allocation_target(self):
        p=self.purchase()
        pay=self.payment('10')
        with SessionLocal() as db:
            db.add(VendorPaymentAllocation(account_id=self.other,vendor_id=self.vendor,site_id=self.site,payment_id=pay['id'],purchase_id=p['id'],amount=Decimal('1')))
            with self.assertRaises(IntegrityError):db.commit()
            db.rollback()


if __name__=='__main__':
    unittest.main()
