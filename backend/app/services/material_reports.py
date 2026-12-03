"""Bounded report data: dated ledger movements, no joins that multiply invoice totals."""
from datetime import timedelta
from decimal import Decimal
from sqlalchemy import select, literal, union_all, func, and_, case
from ..models.materials import (MaterialPurchase as Purchase, MaterialPurchaseItem as Item,
    VendorOpeningBalance as Opening, VendorPayment as Payment, VendorPaymentAllocation as Allocation, Vendor)
from ..models.site import Site
from . import materials as ledger

REPORT_LIMIT = 2000
ZERO = Decimal('0.00')


def report_data(db, account_id, start, end, vendor_id=None, site_id=None):
    vendor = ledger.owned(db, Vendor, account_id, vendor_id) if vendor_id else None
    site = ledger.owned(db, Site, account_id, site_id) if site_id else None
    parts = []
    for model, kind, reversal in ((Purchase, 'Purchase', Purchase.cancelled_on), (Opening, 'Opening balance', Opening.cancelled_on)):
        base = [model.account_id == account_id]
        if vendor_id:
            base.append(model.vendor_id == vendor_id)
        if site_id:
            base.append(model.site_id == site_id)
        for field, label, sign in ((model.date, kind, 1), (reversal, kind + ' cancellation', -1)):
            parts.append(select(field.label('date'), literal(label).label('kind'), model.id.label('id'), model.vendor_id,
                model.site_id, (model.total * sign).label('debit'), literal(Decimal('0')).label('credit'),
                model.notes.label('notes'), (model.correction_reason if sign < 0 else literal(None)).label('reason')).where(*base, field >= start, field <= end))
    # Each allocation is a dated cash movement. Summing these equals payment totals; site filters
    # select only that site's part of a multi-site payment.
    base = [Allocation.account_id == account_id, Payment.account_id == account_id]
    if vendor_id:
        base.append(Allocation.vendor_id == vendor_id)
    if site_id:
        base.append(Allocation.site_id == site_id)
    for field, label, sign in ((Payment.date, 'Payment allocation', 1), (Payment.reversed_on, 'Payment reversal', -1)):
        parts.append(select(field.label('date'), literal(label).label('kind'), Payment.id.label('id'), Allocation.vendor_id,
            Allocation.site_id, literal(Decimal('0')).label('debit'), (Allocation.amount * sign).label('credit'),
            Payment.notes.label('notes'), (Payment.correction_reason if sign < 0 else literal(None)).label('reason')).join(Payment, Payment.id == Allocation.payment_id)
            .where(*base, field >= start, field <= end))
    events = union_all(*parts).subquery()
    rows = [dict(r) for r in db.execute(select(events, Site.name.label('site'), Vendor.name.label('vendor')).join(
        Site, Site.id == events.c.site_id).join(Vendor, Vendor.id == events.c.vendor_id).order_by(
        events.c.date, events.c.kind, events.c.id, events.c.site_id).limit(REPORT_LIMIT + 1)).mappings()]
    if len(rows) > REPORT_LIMIT:
        ledger.fail('This report exceeds 2,000 ledger rows. Choose a shorter date range or a specific site.', 413)
    summary = ledger.period_summary(db, account_id, start, end, site_id, vendor_id)
    opening = ledger.outstanding(db, account_id, start - timedelta(days=1), vendor_id, site_id)
    # Business dates have no intra-day accounting order. Show the actual day-end balance
    # on each row rather than inventing transient negative balances from alphabetic sorting.
    priorities = {'Opening balance': 0, 'Purchase': 1, 'Payment allocation': 2, 'Payment reversal': 3,
                  'Opening balance cancellation': 4, 'Purchase cancellation': 4}
    rows.sort(key=lambda r: (r['date'], priorities[r['kind']], r['id'], r['site_id'], r['debit'], r['credit']))
    daily = {}
    for row in rows:
        daily[row['date']] = daily.get(row['date'], Decimal('0')) + row['debit'] - row['credit']
    running = opening
    closing_by_day = {}
    for day in sorted(daily):
        running += daily[day]
        closing_by_day[day] = running
    for row in rows:
        row['balance'] = closing_by_day[row['date']]
    if running != summary['closing_outstanding']:
        raise RuntimeError('Materials statement reconciliation failed')

    ids = list({r['id'] for r in rows if r['kind'] in {'Purchase', 'Purchase cancellation'}})
    purchases = []
    item_map = {}
    for item in db.query(Item).filter(Item.account_id == account_id, Item.purchase_id.in_(ids)).order_by(Item.id):
        item_map.setdefault(item.purchase_id, []).append(ledger.serialize(item))
    q = ledger.obligations(db, account_id, vendor_id=vendor_id, site_id=site_id)
    balances = {r.id: dict(r) for r in db.execute(select(q).where(q.c.kind == 'purchase', q.c.id.in_(ids))).mappings()}
    for p, s, v in db.query(Purchase, Site.name, Vendor.name).join(Site, Site.id == Purchase.site_id).join(Vendor, Vendor.id == Purchase.vendor_id).filter(
            Purchase.account_id == account_id, Purchase.id.in_(ids)).order_by(Purchase.date, Purchase.id):
        b = balances.get(p.id, {'paid': ZERO, 'pending': ZERO})
        contribution = (p.total if start <= p.date <= end else ZERO) - (p.total if p.cancelled_on and start <= p.cancelled_on <= end else ZERO)
        purchases.append(dict(**ledger.serialize(p), site=s, vendor=v, paid=b['paid'], pending=b['pending'],
            expense_in_period=contribution, items=item_map.get(p.id, [])))

    opening_ids = list({r['id'] for r in rows if r['kind'] in {'Opening balance', 'Opening balance cancellation'}})
    opening_balances_map = {r.id: dict(r) for r in db.execute(select(q).where(q.c.kind == 'opening', q.c.id.in_(opening_ids))).mappings()}
    openings = []
    for o, s, v in db.query(Opening, Site.name, Vendor.name).join(Site, Site.id == Opening.site_id).join(Vendor, Vendor.id == Opening.vendor_id).filter(
            Opening.account_id == account_id, Opening.id.in_(opening_ids)).order_by(Opening.date, Opening.id):
        ob = opening_balances_map.get(o.id, {'paid': ZERO, 'pending': ZERO})
        effect = (o.total if start <= o.date <= end else ZERO) - (o.total if o.cancelled_on and start <= o.cancelled_on <= end else ZERO)
        openings.append(dict(**ledger.serialize(o), site=s, vendor=v, paid=ob['paid'], pending=ob['pending'], effect_in_period=effect))

    payment_ids = {r['id'] for r in rows if r['kind'] in {'Payment allocation', 'Payment reversal'}}
    payments = [ledger.serialize(p) for p in db.query(Payment).filter(Payment.account_id == account_id, Payment.id.in_(payment_ids)).order_by(Payment.date, Payment.id)]
    query = db.query(Allocation, Site.name).join(Site, Site.id == Allocation.site_id).filter(
        Allocation.account_id == account_id, Allocation.payment_id.in_(payment_ids))
    if site_id:
        query = query.filter(Allocation.site_id == site_id)
    allocations = [dict(**ledger.serialize(a), site=site_name) for a, site_name in query.order_by(Allocation.payment_id, Allocation.id)]

    # Aggregated material summary grouped by (category_id, category_name, unit) for included purchases.
    # Incompatible units are never merged; invoice-level charges/discounts/prior cancellations are separated so totals reconcile.
    mat_groups = {}
    transport_total = ZERO
    other_total = ZERO
    discount_total = ZERO
    prior_cancellations_total = ZERO
    for p in purchases:
        in_period_purchase = start <= p['date'] <= end
        cancelled_in_period = bool(p['cancelled_on'] and start <= p['cancelled_on'] <= end)
        if in_period_purchase and not cancelled_in_period:
            for item in p['items']:
                key = (item['category_id'], item['category_name'], item['unit'])
                entry = mat_groups.setdefault(key, dict(category_id=item['category_id'], category_name=item['category_name'],
                                                        unit=item['unit'], quantity=Decimal('0'), amount=ZERO))
                entry['quantity'] += item['quantity']
                entry['amount'] += item['cost']
            transport_total += p['transport']
            other_total += p['other']
            discount_total += p['discount']
        elif not in_period_purchase and cancelled_in_period:
            prior_cancellations_total -= p['total']
    material_summary = sorted(mat_groups.values(), key=lambda r: (-r['amount'], r['category_name'], r['unit']))
    charges_summary = dict(transport=transport_total, other=other_total, discount=discount_total,
                           prior_cancellations_total=prior_cancellations_total)

    # Vendor-level summary across period expenses, period purchase status, and all-history dues.
    vendor_map = {}
    for p in purchases:
        v_entry = vendor_map.setdefault(p['vendor_id'], dict(
            vendor_id=p['vendor_id'], vendor_name=p['vendor'], material_expenses=ZERO,
            purchases=ZERO, paid=ZERO, pending=ZERO, current_vendor_dues=ZERO))
        v_entry['material_expenses'] += p['expense_in_period']
    period_vendor_rows = db.execute(select(q.c.vendor_id, Vendor.name,
        func.coalesce(func.sum(q.c.total), 0).label('purchases'),
        func.coalesce(func.sum(q.c.paid), 0).label('paid'),
        func.coalesce(func.sum(q.c.pending), 0).label('pending')).join(Vendor, Vendor.id == q.c.vendor_id)
        .where(q.c.kind == 'purchase', q.c.date >= start, q.c.date <= end).group_by(q.c.vendor_id, Vendor.name)).mappings()
    for r in period_vendor_rows:
        v_entry = vendor_map.setdefault(r['vendor_id'], dict(
            vendor_id=r['vendor_id'], vendor_name=r['name'], material_expenses=ZERO,
            purchases=ZERO, paid=ZERO, pending=ZERO, current_vendor_dues=ZERO))
        v_entry['purchases'] = r['purchases']
        v_entry['paid'] = r['paid']
        v_entry['pending'] = r['pending']
    dues_rows = db.execute(select(q.c.vendor_id, Vendor.name, func.coalesce(func.sum(q.c.pending), 0).label('dues'))
        .join(Vendor, Vendor.id == q.c.vendor_id).group_by(q.c.vendor_id, Vendor.name)).mappings()
    for r in dues_rows:
        if r['dues'] > 0 or r['vendor_id'] in vendor_map:
            v_entry = vendor_map.setdefault(r['vendor_id'], dict(
                vendor_id=r['vendor_id'], vendor_name=r['name'], material_expenses=ZERO,
                purchases=ZERO, paid=ZERO, pending=ZERO, current_vendor_dues=ZERO))
            v_entry['current_vendor_dues'] = r['dues']
    vendor_summary = sorted(vendor_map.values(), key=lambda r: (-r['material_expenses'], -r['current_vendor_dues'], r['vendor_name']))

    return dict(start=start, end=end, vendor=ledger.serialize(vendor) if vendor else None,
        site=ledger.serialize(site) if site else None, opening_outstanding=opening, period_purchase_total=summary['purchases'],
        **{k: v for k, v in summary.items() if k not in {'start', 'end', 'purchases'}},
        opening_balance_activity=sum((r['debit'] for r in rows if r['kind'].startswith('Opening balance')), ZERO),
        events=rows, purchases=purchases, openings=openings, payments=payments, allocations=allocations,
        material_summary=material_summary, charges_summary=charges_summary, vendor_summary=vendor_summary)


def labour_expense(db, account_id, start, end, site_id=None):
    from ..models.attendance import Attendance
    from ..models.worker import Worker
    from sqlalchemy.orm import contains_eager
    from .wage_service import get_worker_wages_map, resolve_effective_wage
    query = db.query(Attendance).join(Worker, Worker.id == Attendance.worker_id).options(contains_eager(Attendance.worker)).filter(
        Attendance.account_id == account_id, Worker.account_id == account_id, Attendance.date >= start, Attendance.date <= end)
    if site_id:
        query = query.filter(Attendance.site_id == site_id)
    rows = query.all()
    wages = get_worker_wages_map(db, account_id, {r.worker_id for r in rows})
    return sum((Decimal(str(r.work_units)) * resolve_effective_wage(wages.get(r.worker_id, []), r.date, r.worker.daily_wage) for r in rows), Decimal('0'))
