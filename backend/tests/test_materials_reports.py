import unittest
from datetime import date
from decimal import Decimal
from unittest.mock import patch
from tests.test_materials_accounting import AccountingFixture
from tests.test_materials_foundation import client, account
from app.core.database import SessionLocal
from app.models import Worker, Attendance, WorkerWageHistory
from app.models.materials import Vendor, MaterialCategory, MaterialPurchase, VendorPaymentAllocation, VendorPayment
from app.services import materials as ledger
from app.services.material_reports import report_data
from sqlalchemy.exc import IntegrityError


class ReportingTests(AccountingFixture, unittest.TestCase):
    # Reuse end-to-end fixture helpers without rediscovering the accounting test cases.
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
        with SessionLocal() as db:
            vendor=Vendor(account_id=self.other,name='Other-account vendor');db.add(vendor);db.flush()
            pay=VendorPayment(account_id=self.other,vendor_id=vendor.id,date=date(2026,10,2),total=Decimal('1'),method='Cash');db.add(pay);db.flush()
            db.add(VendorPaymentAllocation(account_id=self.other,vendor_id=vendor.id,site_id=self.site,payment_id=pay.id,purchase_id=p['id'],amount=Decimal('1')))
            with self.assertRaises(IntegrityError) as error:db.commit()
            self.assertEqual(error.exception.orig.pgcode,'23503')
            db.rollback()

    def test_day_end_balances_and_cancelled_site_history(self):
        p=self.purchase()
        pay=self.payment('100',date='2026-10-01')
        self.post(f"/payments/{pay['id']}/reverse",dict(confirmed=True,reason='Wrong payment entered'))
        self.post(f"/purchases/{p['id']}/correct",dict(confirmed=True,reason='Wrong purchase entered'))
        with SessionLocal() as db:
            r=report_data(db,self.account,date(2026,10,1),date(2026,12,31),self.vendor)
            self.assertTrue(all(e['balance']>=0 for e in r['events']))
            self.assertEqual(r['closing_outstanding'],0)
            self.assertEqual(sum(p['expense_in_period'] for p in r['purchases']),r['material_expenses'])
        vendor=client.get(f'/api/materials/vendors/{self.vendor}',headers=self.headers).json()
        self.assertEqual(len(vendor['sites']),1)
        history=client.get(f'/api/materials/vendors/{self.vendor}/obligations',headers=self.headers,params={'include_cancelled':True}).json()
        self.assertEqual(history[0]['status'],'Cancelled')
        paid=client.get(f'/api/materials/vendors/{self.vendor}/obligations',headers=self.headers,params={'include_cancelled':True,'status':'Paid'}).json()
        self.assertEqual(paid,[])

    def test_reversal_activity_filter_and_report_limit(self):
        self.purchase();pay=self.payment('50')
        self.post(f"/payments/{pay['id']}/reverse",dict(confirmed=True,reason='Incorrect payment entry'))
        history=client.get(f'/api/materials/vendors/{self.vendor}/payments',headers=self.headers,params={'start':'2026-12-01','end':'2026-12-31'}).json()
        self.assertEqual(history['total'],1)
        with patch('app.services.material_reports.REPORT_LIMIT',0):
            r=client.get('/api/materials/reports',headers=self.headers,params={'start':'2026-10-01','end':'2026-12-31'})
            self.assertEqual(r.status_code,413,r.text)

    def test_analytics_month_and_lifetime_scopes_and_report_breakdowns(self):
        # Prior month purchase (Sept) + current month purchase (Oct) with incompatible units + opening balance
        self.purchase(date='2026-09-15', items=[dict(category_id=self.category, quantity='5', unit='Bags', rate='100')])
        with SessionLocal() as db:
            steel = MaterialCategory(account_id=self.account, name='Steel', is_active=True)
            db.add(steel); db.flush()
            steel_id = steel.id
            w = Worker(account_id=self.account, name='Scope Worker', daily_wage=Decimal('500'), is_active=True)
            db.add(w); db.flush()
            db.add(WorkerWageHistory(account_id=self.account, worker_id=w.id, daily_wage=Decimal('500'), effective_from=date(2026, 1, 1)))
            db.add(Attendance(account_id=self.account, worker_id=w.id, site_id=self.site, date=date(2026, 9, 20), work_units=Decimal('2.0')))
            db.add(Attendance(account_id=self.account, worker_id=w.id, site_id=self.site, date=date(2026, 10, 10), work_units=Decimal('1.0')))
            db.add(Attendance(account_id=self.account, worker_id=w.id, site_id=None, date=date(2026, 10, 11), work_units=Decimal('1.0')))
            db.commit()
        self.purchase(date='2026-10-05', items=[
            dict(category_id=self.category, quantity='10', unit='Bags', rate='200'),
            dict(category_id=self.category, quantity='2', unit='Brass', rate='1000'),
            dict(category_id=steel_id, quantity='50', unit='Kg', rate='60'),
        ], transport='150', other='50', discount='100')
        self.post('/openings', dict(vendor_id=self.vendor, site_id=self.site, date='2026-09-01', total='400', confirmed=True))
        self.payment('1000', date='2026-10-12')

        # Month scope (Oct 2026): labour=500 (site), unassigned=500, material=2000+2000+3000+150+50-100=7100, combined=7600
        oct_analytics = client.get('/api/sites/analytics', headers=self.headers, params={'year': 2026, 'month': 10, 'scope': 'month'}).json()
        self.assertEqual(Decimal(str(oct_analytics['total_labour_expense'])), Decimal('500'))
        self.assertEqual(Decimal(str(oct_analytics['unassigned_labour_expense'])), Decimal('500'))
        self.assertEqual(Decimal(str(oct_analytics['material_expenses'])), Decimal('7100'))
        self.assertEqual(Decimal(str(oct_analytics['combined_expenses'])), Decimal('7600'))

        # Lifetime scope: labour=1500 (site: 1000 Sept + 500 Oct), unassigned=500, material=500+7100=7600, combined=9100
        life_analytics = client.get('/api/sites/analytics', headers=self.headers, params={'year': 2026, 'month': 10, 'scope': 'lifetime'}).json()
        self.assertEqual(life_analytics['scope'], 'lifetime')
        self.assertEqual(Decimal(str(life_analytics['total_labour_expense'])), Decimal('1500'))
        self.assertEqual(Decimal(str(life_analytics['material_expenses'])), Decimal('7600'))
        self.assertEqual(Decimal(str(life_analytics['combined_expenses'])), Decimal('9100'))
        # Opening balance (400) must NOT inflate material expenses, only vendor dues: 400 + 500 + 7100 - 1000 = 7000
        self.assertEqual(Decimal(str(life_analytics['current_vendor_dues'])), Decimal('7000'))

        # Report breakdowns keep Bags and Brass separate for the same category and include site names on allocations
        rep = client.get('/api/materials/reports', headers=self.headers, params={'start': '2026-10-01', 'end': '2026-10-31', 'site_id': self.site}).json()
        self.assertEqual(len(rep['material_summary']), 3)
        self.assertEqual(Decimal(str(rep['charges_summary']['transport'])), Decimal('150'))
        self.assertEqual(Decimal(str(rep['charges_summary']['other'])), Decimal('50'))
        self.assertEqual(Decimal(str(rep['charges_summary']['discount'])), Decimal('100'))
        self.assertEqual(len(rep['vendor_summary']), 1)
        self.assertEqual(Decimal(str(rep['vendor_summary'][0]['current_vendor_dues'])), Decimal('7000'))
        self.assertTrue(all(a.get('site') for a in rep['allocations']))


if __name__=='__main__':
    unittest.main()
