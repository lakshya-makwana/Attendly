"""End-to-end accounting tests on the identity-verified local PostgreSQL cluster."""
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from decimal import Decimal
from uuid import uuid4
from unittest.mock import patch
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from tests.test_materials_foundation import account, client
from app.core.database import SessionLocal
from app.models import Site
from app.models.materials import VendorPaymentAllocation, MaterialPurchase, MaterialPurchaseItem
from app.services.materials import outstanding, period_summary
from app.core.business_date import business_today


class AccountingFixture:
    def setUp(self):
        self.account, self.site, self.headers = account()
        self.other, self.other_site, self.other_headers = account()
        self.vendor = self.post('/vendors', {'name': 'Shree Traders'})['id']
        self.categories = client.get('/api/materials/categories', headers=self.headers).json()
        self.category = self.categories[0]['id']
        with SessionLocal() as db:
            site = Site(account_id=self.account, name='Test site B', is_active=True)
            db.add(site)
            db.commit()
            self.site_b = site.id

    def request(self, path, body, key=None, headers=None):
        return client.post('/api/materials' + path, headers={**(headers or self.headers),
            'Idempotency-Key': key or uuid4().hex}, json=body)

    def post(self, path, body, key=None):
        result = self.request(path, body, key)
        self.assertIn(result.status_code, (200, 201), result.text)
        return result.json()

    def purchase(self, **changes):
        body = dict(date='2026-10-01', site_id=self.site, vendor_id=self.vendor,
            items=[dict(category_id=self.category, quantity='1', unit='Bags', rate='100')])
        body.update(changes)
        return self.post('/purchases', body)

    def payment(self, amount='100', **changes):
        body = dict(date='2026-10-02', vendor_id=self.vendor, total=amount, method='UPI')
        body.update(changes)
        return self.post('/payments', body)

    def balance(self, day=None):
        with SessionLocal() as db:
            return outstanding(db, self.account, day, self.vendor)


class AccountingTests(AccountingFixture, unittest.TestCase):
    def test_purchase_replacement_and_invalid_correction_roll_back_atomically(self):
        original=self.purchase()
        replacement=dict(date=business_today().isoformat(),site_id=self.site,vendor_id=self.vendor,
            items=[dict(category_id=self.category,quantity='2',rate='40',unit='Bags')])
        bad={**replacement,'site_id':self.other_site}
        response=self.request(f"/purchases/{original['id']}/correct",dict(confirmed=True,reason='Correct quantity',replacement=bad))
        self.assertEqual(response.status_code,404)
        self.assertEqual(self.balance(),100)
        row=client.get(f"/api/materials/purchases/{original['id']}",headers=self.headers).json()
        self.assertIsNone(row['cancelled_on'])
        corrected=self.post(f"/purchases/{original['id']}/correct",dict(confirmed=True,reason='Correct quantity',replacement=replacement))
        self.assertEqual(corrected['replaces_id'],original['id'])
        self.assertEqual(self.balance(),80)
        self.assertEqual(self.balance(date(2026,11,30)),100)
        vendor=client.get(f'/api/materials/vendors/{self.vendor}',headers=self.headers)
        self.assertEqual(vendor.status_code,200,vendor.text)
        logs=client.get(f'/api/materials/vendors/{self.vendor}/obligations',headers=self.headers,params={'include_cancelled':True}).json()
        self.assertEqual({r['status'] for r in logs},{'Cancelled','Pending'})
        self.assertEqual(len(logs),2)

    def test_opening_invalid_paid_correction_and_payment_reversal(self):
        body=dict(vendor_id=self.vendor,site_id=self.site,date='2026-09-01',total='100',confirmed=True)
        for change in [dict(total='0'),dict(total='-1'),dict(confirmed=False),dict(date='2099-01-01')]:
            self.assertEqual(self.request('/openings',{**body,**change}).status_code,422)
        opening=self.post('/openings',body)
        payment=self.payment('20')
        response=self.request(f"/openings/{opening['id']}/correct",dict(confirmed=True,reason='Incorrect opening entry',replacement={**body,'total':'10'}))
        self.assertEqual(response.status_code,409)
        self.assertEqual(self.balance(),80)
        self.post(f"/payments/{payment['id']}/reverse",dict(confirmed=True,reason='Wrong opening payment'))
        self.assertEqual(self.balance(),100)

    def test_concurrent_purchase_creation_with_initial_payment_only_once(self):
        key=uuid4().hex
        body=dict(date='2026-10-01',site_id=self.site,vendor_id=self.vendor,initial_payment='20',method='Cash',
                  items=[dict(category_id=self.category,quantity='1',unit='Bags',rate='100')])
        with ThreadPoolExecutor(max_workers=2) as pool:
            rows=list(pool.map(lambda _:self.request('/purchases',body,key),range(2)))
        self.assertEqual([r.status_code for r in rows],[201,201])
        self.assertEqual(rows[0].json()['id'],rows[1].json()['id'])
        self.assertEqual(self.balance(),80)
        self.assertEqual(len(rows[0].json()['payments']),1)

    def test_correction_requires_confirmation_reason_and_request_key(self):
        original=self.purchase()
        for body in [dict(confirmed=False,reason='Wrong invoice'),dict(confirmed=True,reason='bad'),dict(confirmed=True,reason='     ')]:
            self.assertEqual(self.request(f"/purchases/{original['id']}/correct",body).status_code,422)
        body=dict(site_id=self.site,vendor_id=self.vendor,items=[dict(category_id=self.category,quantity='1',unit='Bags',rate='100')])
        self.assertEqual(client.post('/api/materials/purchases',headers=self.headers,json=body).status_code,422)
        self.assertEqual(self.balance(),100)

    def test_multi_item_decimal_rounding_charges_discount_initial_payment(self):
        row = self.purchase(items=[dict(category_id=self.category, quantity='1.005', unit='Tonnes', rate='1'),
            dict(category_id=self.category, quantity='2.0001', unit='Brass', rate='10.1234')],
            transport='10', other='5', discount='1', initial_payment='10', method='Cash')
        self.assertEqual(Decimal(str(row['subtotal'])), Decimal('21.26'))
        self.assertEqual(Decimal(str(row['total'])), Decimal('35.26'))
        self.assertEqual(Decimal(str(row['pending'])), Decimal('25.26'))
        self.assertEqual(row['status'], 'Partially paid')
        self.assertEqual(len(row['payments']), 1)
        listing = client.get('/api/materials/purchases', headers=self.headers, params={'year':2026,'month':10}).json()
        self.assertEqual(Decimal(str(listing['summary']['purchases'])), Decimal('35.26'))

    def test_zero_total_is_paid(self):
        row = self.purchase(discount='100')
        self.assertEqual(row['status'], 'Paid')
        self.assertEqual(self.balance(), 0)

    def test_purchase_idempotency_and_payload_conflict(self):
        key = uuid4().hex
        body = dict(site_id=self.site, vendor_id=self.vendor, initial_payment='20', method='Cash',
            items=[dict(category_id=self.category, quantity='1', unit='Bags', rate='100')])
        one = self.post('/purchases', body, key)
        two = self.post('/purchases', body, key)
        self.assertEqual(one['id'], two['id'])
        self.assertEqual(self.balance(), 80)
        self.assertEqual(self.request('/purchases', {**body,'discount':'1'}, key).status_code, 409)

    def test_invalid_purchase_inputs_and_atomicity(self):
        body = dict(site_id=self.site,vendor_id=self.vendor,items=[dict(category_id=self.category,quantity='1',unit='Bags',rate='100')])
        cases = [dict(discount='101'), dict(initial_payment='101', method='Cash'), dict(initial_payment='1'),
                 dict(transport='-1'), dict(items=[]), dict(items=body['items']*51), dict(date='2099-01-01'),
                 dict(items=[dict(category_id=self.category,quantity='0',unit='Bags',rate='1')]),
                 dict(items=[dict(category_id=self.category,quantity='NaN',unit='Bags',rate='1')]),
                 dict(items=[dict(category_id=self.category,quantity='1',unit='',rate='1')]),
                 dict(items=[dict(category_id=self.category,quantity='99999999',unit='Bags',rate='99999999')])]
        for change in cases:
            with self.subTest(change=change):
                self.assertIn(self.request('/purchases', {**body, **change}).status_code, (400,422))
        self.assertEqual(self.balance(), 0)

    def test_full_partial_and_multiple_payments(self):
        p = self.purchase()
        self.payment('20')
        self.payment('30')
        self.assertEqual(self.balance(), 50)
        self.payment('50')
        detail=client.get(f"/api/materials/purchases/{p['id']}",headers=self.headers).json()
        self.assertEqual(detail['status'],'Paid')
        self.assertEqual(len(detail['payments']),3)

    def test_cross_site_oldest_first_and_manual_allocation(self):
        p1=self.purchase(date='2026-10-02')
        p2=self.purchase(site_id=self.site_b,date='2026-10-01')
        preview=self.post('/payments/preview',dict(vendor_id=self.vendor,total='150',date='2026-10-03',method='Cash'))
        self.assertEqual([r['id'] for r in preview['allocations']], [p2['id'],p1['id']])
        self.payment('120',date='2026-10-03',allocations=[dict(kind='purchase',id=p1['id'],site_id=self.site,amount='100'),
            dict(kind='purchase',id=p2['id'],site_id=self.site_b,amount='20')])
        self.assertEqual(self.balance(),80)

    def test_allocation_failures(self):
        p=self.purchase()
        body=dict(vendor_id=self.vendor,total='100',date='2026-10-03',method='Cash')
        parts=[dict(kind='purchase',id=p['id'],site_id=self.site,amount='90')]
        for changed in [dict(total='101'),dict(total='0'),dict(total='-1'),dict(date='2026-09-30'),
            dict(allocations=parts),dict(allocations=[{**parts[0],'site_id':self.other_site,'amount':'100'}]),
            dict(allocations=[{**parts[0],'id':999999999,'amount':'100'}]),dict(allocations=parts*2)]:
            self.assertIn(self.request('/payments',{**body,**changed}).status_code,(400,409,422))
        self.assertEqual(self.balance(),100)

    def test_payment_idempotency_and_concurrent_overpayment(self):
        self.purchase()
        body=dict(vendor_id=self.vendor,total='70',date='2026-10-02',method='Cash')
        with ThreadPoolExecutor(max_workers=2) as pool:
            results=list(pool.map(lambda _: self.request('/payments',body),range(2)))
        self.assertEqual(sorted(r.status_code for r in results),[201,400])
        self.assertEqual(self.balance(),30)
        key=uuid4().hex
        body['total']='30'
        first=self.post('/payments',body,key)
        second=self.post('/payments',body,key)
        self.assertEqual(first['id'],second['id'])
        self.assertEqual(self.balance(),0)

    def test_concurrent_same_request_only_once(self):
        self.purchase()
        key=uuid4().hex
        body=dict(vendor_id=self.vendor,total='70',date='2026-10-02',method='Cash')
        with ThreadPoolExecutor(max_workers=2) as pool:
            results=list(pool.map(lambda _:self.request('/payments',body,key),range(2)))
        self.assertEqual([r.status_code for r in results],[201,201])
        self.assertEqual(results[0].json()['id'],results[1].json()['id'])
        self.assertEqual(self.balance(),30)

    def test_opening_multisite_settlement_duplicate_and_exclusion(self):
        body=dict(vendor_id=self.vendor,site_id=self.site,date='2026-09-01',total='25000',confirmed=True)
        opening=self.post('/openings',body)
        self.post('/openings',{**body,'site_id':self.site_b,'total':'15000'})
        self.assertEqual(self.request('/openings',body).status_code,409)
        self.payment('30000',date='2026-10-01')
        self.assertEqual(self.balance(),10000)
        self.payment('10000')
        self.assertEqual(self.balance(),0)
        with SessionLocal() as db:
            summary=period_summary(db,self.account,date(2026,9,1),date(2026,9,30))
            self.assertEqual(summary['material_expenses'],0)
            self.assertEqual(summary['closing_outstanding'],40000)

    def test_payment_reversal_preserves_dates_and_history(self):
        self.purchase(date='2026-10-01')
        pay=self.payment('60',date='2026-11-01')
        self.assertEqual(self.balance(date(2026,10,31)),100)
        self.assertEqual(self.balance(date(2026,11,30)),40)
        self.post(f"/payments/{pay['id']}/reverse",dict(confirmed=True,reason='Wrong payment recorded'))
        self.assertEqual(self.balance(),100)
        self.assertEqual(self.balance(date(2026,11,30)),40)
        self.assertEqual(self.request(f"/payments/{pay['id']}/reverse",dict(confirmed=True,reason='Wrong payment recorded')).status_code,409)
        history=client.get(f'/api/materials/vendors/{self.vendor}/payments',headers=self.headers).json()
        self.assertTrue(history['rows'][0]['reversed_on'])
        self.assertEqual(len(history['rows'][0]['allocations']),1)

    def test_backdated_payment_cannot_overpay_before_later_reversal(self):
        self.purchase()
        pay=self.payment('100',date='2026-11-01')
        self.post(f"/payments/{pay['id']}/reverse",dict(confirmed=True,reason='Incorrect payment'))
        self.assertEqual(self.request('/payments',dict(vendor_id=self.vendor,total='100',date='2026-11-02',method='Cash')).status_code,400)

    def test_purchase_correction_cancellation_and_paid_protection(self):
        p=self.purchase(initial_payment='20',method='Cash')
        correction=dict(confirmed=True,reason='Incorrect quantities')
        self.assertEqual(self.request(f"/purchases/{p['id']}/correct",correction).status_code,409)
        pay=p['payments'][0]
        self.post(f"/payments/{pay['id']}/reverse",dict(confirmed=True,reason='Reverse incorrect initial payment'))
        cancelled=self.post(f"/purchases/{p['id']}/correct",correction)
        self.assertEqual(cancelled['status'],'Cancelled')
        self.assertEqual(self.balance(),0)
        self.assertEqual(self.balance(date(2026,11,30)),80)
        with SessionLocal() as db:
            self.assertIsNotNone(db.get(MaterialPurchase,p['id']))
            self.assertEqual(db.query(MaterialPurchaseItem).filter_by(purchase_id=p['id']).count(),1)

    def test_opening_correction_history(self):
        opening=self.post('/openings',dict(vendor_id=self.vendor,site_id=self.site,date='2026-09-01',total='100',confirmed=True))
        replacement=dict(vendor_id=self.vendor,site_id=self.site,date=business_today().isoformat(),total='80',confirmed=True)
        row=self.post(f"/openings/{opening['id']}/correct",dict(confirmed=True,reason='Correct existing dues',replacement=replacement))
        self.assertEqual(row['replaces_id'],opening['id'])
        self.assertEqual(self.balance(),80)
        self.assertEqual(self.balance(date(2026,11,30)),100)

    def test_cross_account_nested_ids_filters_and_cross_vendor(self):
        p=self.purchase()
        other_category=client.get('/api/materials/categories',headers=self.other_headers).json()[0]['id']
        body=dict(vendor_id=self.vendor,site_id=self.site,items=[dict(category_id=self.category,quantity='1',unit='Bags',rate='100')])
        for changed in [dict(site_id=self.other_site),dict(items=[dict(category_id=other_category,quantity='1',unit='Bags',rate='100')])]:
            self.assertIn(self.request('/purchases',{**body,**changed}).status_code,(400,404))
        self.assertEqual(self.request('/purchases',body,headers=self.other_headers).status_code,404)
        for path in [f"/purchases/{p['id']}",f'/vendors/{self.vendor}',f'/vendors/{self.vendor}/payments',f'/vendors/{self.vendor}/obligations']:
            self.assertEqual(client.get('/api/materials'+path,headers=self.other_headers).status_code,404)
        self.assertEqual(client.get('/api/materials/purchases',headers=self.headers,params={'site_id':self.other_site}).status_code,404)
        v2=self.post('/vendors',{'name':'Other vendor'})['id']
        self.assertEqual(self.request('/payments',dict(vendor_id=v2,total='100',method='Cash',allocations=[dict(kind='purchase',id=p['id'],site_id=self.site,amount='100')])).status_code,400)

    def test_site_deletion_and_category_vendor_deactivation_preserve_history(self):
        p=self.purchase()
        self.assertEqual(client.delete(f'/api/sites/{self.site}',headers=self.headers).status_code,400)
        client.put(f'/api/materials/vendors/{self.vendor}',headers=self.headers,json={'name':'Inactive vendor','is_active':False})
        client.put(f'/api/materials/categories/{self.category}',headers=self.headers,json={'name':'Renamed','is_active':False})
        self.payment('100')
        detail=client.get(f"/api/materials/purchases/{p['id']}",headers=self.headers).json()
        self.assertNotEqual(detail['items'][0]['category_name'],'Renamed')
        self.assertEqual(detail['status'],'Paid')

    def test_month_and_year_rollover_payments_do_not_change_incurred_expense(self):
        self.purchase(date='2025-12-31')
        self.payment('60',date='2026-01-01')
        with SessionLocal() as db:
            dec=period_summary(db,self.account,date(2025,12,1),date(2025,12,31))
            jan=period_summary(db,self.account,date(2026,1,1),date(2026,1,31))
            self.assertEqual(dec['material_expenses'],100)
            self.assertEqual(dec['closing_outstanding'],100)
            self.assertEqual(jan['material_expenses'],0)
            self.assertEqual(jan['payments_made'],60)
            self.assertEqual(jan['closing_outstanding'],40)


if __name__=='__main__':
    unittest.main()
