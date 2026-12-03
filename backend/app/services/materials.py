"""Authoritative Decimal ledger and date-aware aggregate queries. No floating-point money."""
import hashlib
import json
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from fastapi import HTTPException
from sqlalchemy import and_, or_, func, literal, select, union_all, case, text
from sqlalchemy.dialects.postgresql import insert
from ..core.business_date import business_today
from ..models.admin import AdminSettings
from ..models.site import Site
from ..models.materials import (MaterialCategory, Vendor, MaterialPurchase as Purchase,
    MaterialPurchaseItem as Item, VendorOpeningBalance as Opening, VendorPayment as Payment,
    VendorPaymentAllocation as Allocation, MaterialRequest)
from .demo_guard import enforce_demo_quota

ZERO = Decimal('0.00')
MAX_MONEY = Decimal('9999999999.99')
DEFAULT_CATEGORIES = ('Sand', 'Cement', 'Block', 'Adhesive', 'Joining mortar', 'Metal', 'Crush sand')


def money(value):
    return Decimal(value).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)


def fail(message, code=400):
    raise HTTPException(code, message)


def owned(db, model, account_id, resource_id, active=False, lock=False):
    query = db.query(model).filter(model.account_id == account_id, model.id == resource_id)
    if lock:
        query = query.with_for_update()
    row = query.first()
    if row is None:
        fail('Record not found', 404)
    if active and not row.is_active:
        fail('Select an active vendor, site or category')
    return row


def serialize(row):
    return {c.name: getattr(row, c.name) for c in row.__table__.columns if c.name != 'account_id'}


def seed_categories(db, account_id):
    # Stable codes keep renamed/deactivated defaults from being recreated on the next visit.
    if db.query(MaterialCategory.id).filter(MaterialCategory.account_id==account_id,
            MaterialCategory.default_code.isnot(None)).count()==len(DEFAULT_CATEGORIES):
        return
    for name in DEFAULT_CATEGORIES:
        db.execute(insert(MaterialCategory).values(account_id=account_id, name=name,
            default_code=name.lower().replace(' ', '_'), is_active=True).on_conflict_do_nothing())
    db.flush()


def financial_write(db, admin, key, operation, payload, model, action):
    """Account row lock serializes ledger writes, including idempotency checks and demo quotas.

    Lock order is always account -> vendor -> obligations. No request may acquire a vendor first.
    A committed request key is retained permanently; replay with a different payload is rejected.
    """
    account_id = admin['account_id']
    db.execute(text("SET LOCAL lock_timeout = '5s'"))
    db.query(AdminSettings).filter(AdminSettings.id == account_id).with_for_update().one()
    digest = hashlib.sha256((operation + ':' + json.dumps(payload.model_dump(mode='json'),
        sort_keys=True, separators=(',', ':'))).encode()).hexdigest()
    previous = db.query(MaterialRequest).filter_by(account_id=account_id, key=key).first()
    if previous:
        if previous.digest != digest or previous.operation != operation:
            fail('This request key has already been used for different information', 409)
        return owned(db, model, account_id, previous.resource_id)
    enforce_demo_quota(db, admin, MaterialRequest, 1000, 'materials financial operations')
    row = action()
    db.flush()
    db.add(MaterialRequest(account_id=account_id, key=key, digest=digest,
                           operation=operation, resource_id=row.id))
    db.flush()
    return row


def obligations(db, account_id, as_of=None, vendor_id=None, site_id=None):
    """One row per obligation; aggregate allocations BEFORE joining to avoid invoice multiplication."""
    day = as_of or business_today()
    parts = []
    for model, target, kind in ((Purchase, Allocation.purchase_id, 'purchase'),
                                (Opening, Allocation.opening_id, 'opening')):
        paid = select(target.label('target_id'), func.sum(Allocation.amount).label('paid')).join(
            Payment, Payment.id == Allocation.payment_id).where(
                Allocation.account_id == account_id, Payment.account_id == account_id,
                Payment.date <= day, or_(Payment.reversed_on.is_(None), Payment.reversed_on > day)
            ).group_by(target).subquery()
        amount_paid = func.coalesce(paid.c.paid, 0)
        stmt = select(literal(kind).label('kind'), model.id.label('id'), model.vendor_id,
            model.site_id, model.date, model.total, amount_paid.label('paid'),
            (model.total - amount_paid).label('pending')).outerjoin(paid, paid.c.target_id == model.id).where(
                model.account_id == account_id, model.date <= day,
                or_(model.cancelled_on.is_(None), model.cancelled_on > day))
        if vendor_id:
            stmt = stmt.where(model.vendor_id == vendor_id)
        if site_id:
            stmt = stmt.where(model.site_id == site_id)
        parts.append(stmt)
    return union_all(*parts).subquery()


def outstanding(db, account_id, as_of=None, vendor_id=None, site_id=None):
    q = obligations(db, account_id, as_of, vendor_id, site_id)
    return money(db.execute(select(func.coalesce(func.sum(q.c.pending), 0))).scalar_one())


def allocation_plan(db, account_id, data):
    owned(db, Vendor, account_id, data.vendor_id)  # inactive vendor debts remain payable
    if data.site_ids:
        for site_id in data.site_ids:
            owned(db, Site, account_id, site_id)
    q = obligations(db, account_id, vendor_id=data.vendor_id)
    stmt = select(q).where(q.c.pending > 0, q.c.date <= data.date)
    if data.site_ids:
        stmt = stmt.where(q.c.site_id.in_(data.site_ids))
    if data.allocations is not None:
        stmt = stmt.where(or_(and_(q.c.kind=='purchase',q.c.id.in_([a.id for a in data.allocations if a.kind=='purchase'])),
                              and_(q.c.kind=='opening',q.c.id.in_([a.id for a in data.allocations if a.kind=='opening']))))
    rows = [dict(r) for r in db.execute(stmt.order_by(q.c.date, q.c.kind, q.c.id).limit(201)).mappings()]
    # A backdated payment must fit at EVERY subsequent ledger boundary, including before a
    # later reversal. Checking only today's balance would allow historical overpayments.
    histories = {}
    history = db.query(Allocation, Payment).join(Payment, Payment.id == Allocation.payment_id).filter(
        Allocation.account_id == account_id, Allocation.vendor_id == data.vendor_id,
        or_(Allocation.purchase_id.in_([r['id'] for r in rows if r['kind']=='purchase']),
            Allocation.opening_id.in_([r['id'] for r in rows if r['kind']=='opening']))).all()
    for allocation, payment in history:
        target = ('purchase', allocation.purchase_id) if allocation.purchase_id else ('opening', allocation.opening_id)
        histories.setdefault(target, []).append((allocation.amount, payment.date, payment.reversed_on))
    for row in rows:
        movements = histories.get((row['kind'], row['id']), [])
        boundaries = {data.date, *(on for _, on, _ in movements if on >= data.date)}
        peak_paid = max((sum((amount for amount, on, reversed_on in movements
            if on <= boundary and (reversed_on is None or reversed_on > boundary)), ZERO)
            for boundary in boundaries), default=ZERO)
        row['available'] = min(row['pending'], row['total'] - peak_paid)
    eligible = {(r['kind'], r['id']): r for r in rows}
    plan, remaining = [], data.total
    if data.allocations is not None:
        used = set()
        for allocation in data.allocations:
            key = (allocation.kind, allocation.id)
            target = eligible.get(key)
            if key in used or not target or target['site_id'] != allocation.site_id:
                fail('Invalid, duplicate or ineligible allocation target')
            if allocation.amount > target['available']:
                fail('Allocation exceeds the outstanding balance at the payment date or a later historical boundary', 409)
            used.add(key)
            plan.append(dict(kind=allocation.kind, id=allocation.id,
                             site_id=allocation.site_id, amount=allocation.amount))
            remaining -= allocation.amount
    else:
        for row in rows:
            amount = min(remaining, row['available'])
            if amount > 0:
                plan.append(dict(kind=row['kind'], id=row['id'], site_id=row['site_id'], amount=amount))
                remaining -= amount
            if remaining == 0:
                break
    if remaining != 0:
        fail('Allocations must exactly equal the payment; unallocated credits and overpayments are not supported')
    if len(plan) > 200:
        fail('Allocate to at most 200 obligations per payment')
    return plan


def create_payment(db, admin, data):
    account_id = admin['account_id']
    owned(db, Vendor, account_id, data.vendor_id, lock=True)
    enforce_demo_quota(db, admin, Payment, 200, 'vendor payments')
    plan = allocation_plan(db, account_id, data)
    payment = Payment(account_id=account_id, **data.model_dump(exclude={'allocations', 'site_ids'}))
    db.add(payment)
    db.flush()
    for part in plan:
        db.add(Allocation(account_id=account_id, vendor_id=data.vendor_id, payment_id=payment.id,
            site_id=part['site_id'], amount=part['amount'],
            purchase_id=part['id'] if part['kind'] == 'purchase' else None,
            opening_id=part['id'] if part['kind'] == 'opening' else None))
    db.flush()
    return payment


def create_purchase(db, admin, data, replaces_id=None):
    from ..schemas.materials import PaymentInput, AllocationInput
    account_id = admin['account_id']
    owned(db, Vendor, account_id, data.vendor_id, active=True, lock=True)
    owned(db, Site, account_id, data.site_id, active=True)
    enforce_demo_quota(db, admin, Purchase, 200, 'material purchases')
    categories = {c.id: c for c in db.query(MaterialCategory).filter(
        MaterialCategory.account_id == account_id,
        MaterialCategory.id.in_({i.category_id for i in data.items})).all()}
    items, subtotal = [], ZERO
    for item in data.items:
        category = categories.get(item.category_id)
        if not category or not category.is_active:
            fail('Select an active category from this account')
        cost = money(item.quantity * item.rate)
        if cost > MAX_MONEY:
            fail('Item cost exceeds the supported limit')
        subtotal += cost
        items.append(dict(**item.model_dump(), category_name=category.name, cost=cost))
    total = money(subtotal + data.transport + data.other - data.discount)
    if not ZERO <= total <= MAX_MONEY or subtotal > MAX_MONEY:
        fail('Purchase total is outside the supported range')
    if data.initial_payment > total or (data.initial_payment and not data.method):
        fail('Initial payment must not exceed the purchase total and requires a payment method')
    purchase = Purchase(account_id=account_id, replaces_id=replaces_id, subtotal=subtotal, total=total,
        **data.model_dump(exclude={'items', 'initial_payment', 'method', 'reference'}))
    db.add(purchase)
    db.flush()
    for item in items:
        db.add(Item(account_id=account_id, purchase_id=purchase.id, **item))
    db.flush()
    if data.initial_payment:
        create_payment(db, admin, PaymentInput(vendor_id=data.vendor_id, date=data.date,
            total=data.initial_payment, method=data.method, reference=data.reference, notes='Initial purchase payment',
            allocations=[AllocationInput(kind='purchase', id=purchase.id, site_id=data.site_id, amount=data.initial_payment)]))
    return purchase


def create_opening(db, admin, data, replaces_id=None):
    account_id = admin['account_id']
    owned(db, Vendor, account_id, data.vendor_id, lock=True)
    owned(db, Site, account_id, data.site_id)
    enforce_demo_quota(db, admin, Opening, 100, 'opening balances')
    if db.query(Opening).filter_by(account_id=account_id, vendor_id=data.vendor_id,
            site_id=data.site_id, date=data.date, cancelled_on=None).first():
        fail('An active opening balance already exists for this vendor, site and date', 409)
    row = Opening(account_id=account_id, replaces_id=replaces_id, **data.model_dump(exclude={'confirmed'}))
    db.add(row)
    db.flush()
    return row


def cancel_obligation(db, account_id, row, reason):
    if row.cancelled_on:
        fail('This entry has already been cancelled', 409)
    target = Allocation.purchase_id if isinstance(row, Purchase) else Allocation.opening_id
    paid = db.query(func.coalesce(func.sum(Allocation.amount), 0)).join(Payment,
        Payment.id == Allocation.payment_id).filter(Allocation.account_id == account_id,
        target == row.id, Payment.reversed_on.is_(None)).scalar()
    if paid:
        fail('Reverse the associated payments before correcting or cancelling this entry', 409)
    row.cancelled_on = business_today()
    row.correction_reason = reason
    db.flush()
    return row


def purchase_details(db, account_id, row):
    result = serialize(row)
    result['vendor'] = owned(db, Vendor, account_id, row.vendor_id).name
    result['site'] = owned(db, Site, account_id, row.site_id).name
    result['items'] = [serialize(i) for i in db.query(Item).filter_by(account_id=account_id, purchase_id=row.id).order_by(Item.id)]
    history = db.query(Allocation, Payment).join(Payment, Payment.id == Allocation.payment_id).filter(
        Allocation.account_id == account_id, Allocation.purchase_id == row.id).order_by(Payment.date, Payment.id).all()
    result['payments'] = [dict(**serialize(p), allocated=a.amount) for a, p in history]
    result['paid'] = sum((a.amount for a, p in history if p.reversed_on is None), ZERO)
    result['pending'] = ZERO if row.cancelled_on else row.total - result['paid']
    result['status'] = 'Cancelled' if row.cancelled_on else payment_status(row.total, result['paid'])
    return result


def payment_status(total, paid):
    return 'Paid' if total == paid else 'Partially paid' if paid else 'Pending'


def period_summary(db, account_id, start, end, site_id=None, vendor_id=None):
    """Incurred cost uses signed purchase/cancellation dates; cash activity uses payment/reversal dates."""
    def activity(model, field, reversal):
        conditions = [model.account_id == account_id]
        if site_id and model is Purchase:
            conditions.append(model.site_id == site_id)
        if vendor_id:
            conditions.append(model.vendor_id == vendor_id)
        gross = db.query(func.coalesce(func.sum(field), 0)).filter(*conditions, model.date >= start, model.date <= end).scalar()
        reversed_total = db.query(func.coalesce(func.sum(field), 0)).filter(*conditions, reversal >= start, reversal <= end).scalar()
        return money(gross - reversed_total)
    material_expenses = activity(Purchase, Purchase.total, Purchase.cancelled_on)
    if site_id:
        conditions = [Allocation.account_id == account_id, Allocation.site_id == site_id]
        if vendor_id:
            conditions.append(Allocation.vendor_id == vendor_id)
        cash = db.query(func.coalesce(func.sum(Allocation.amount), 0)).join(Payment, Payment.id == Allocation.payment_id).filter(
            *conditions, Payment.date >= start, Payment.date <= end).scalar()
        reversed_cash = db.query(func.coalesce(func.sum(Allocation.amount), 0)).join(Payment, Payment.id == Allocation.payment_id).filter(
            *conditions, Payment.reversed_on >= start, Payment.reversed_on <= end).scalar()
        payments = money(cash - reversed_cash)
    else:
        payments = activity(Payment, Payment.total, Payment.reversed_on)
    q = obligations(db, account_id, vendor_id=vendor_id, site_id=site_id)
    period = select(func.coalesce(func.sum(q.c.total), 0), func.coalesce(func.sum(q.c.paid), 0),
                    func.coalesce(func.sum(q.c.pending), 0)).where(q.c.kind == 'purchase', q.c.date >= start, q.c.date <= end)
    purchases, paid, pending = db.execute(period).one()
    return dict(material_expenses=material_expenses, purchases=purchases, paid=paid, pending=pending,
        payments_made=payments, current_outstanding=outstanding(db, account_id, vendor_id=vendor_id, site_id=site_id),
        closing_outstanding=outstanding(db, account_id, end, vendor_id, site_id), start=start, end=end)


def vendor_summary(db, account_id, vendor_id=None):
    q = obligations(db, account_id, vendor_id=vendor_id)
    rows = db.execute(select(q.c.vendor_id, func.sum(q.c.total).label('obligations'),
        func.sum(q.c.paid).label('payments'), func.sum(q.c.pending).label('outstanding'),
        func.count(func.distinct(q.c.site_id)).label('sites'),
        func.sum(case((q.c.kind == 'purchase', q.c.total), else_=0)).label('purchases')
        ).group_by(q.c.vendor_id)).mappings().all()
    return {r['vendor_id']: dict(r) for r in rows}


def dashboard_totals(db, account_id, start, end):
    q = obligations(db, account_id)
    expense = select(func.coalesce(func.sum(
        case((and_(Purchase.date >= start, Purchase.date <= end), Purchase.total), else_=0)
        - case((and_(Purchase.cancelled_on >= start, Purchase.cancelled_on <= end), Purchase.total), else_=0)), 0)
    ).where(Purchase.account_id == account_id).scalar_subquery()
    dues = select(func.coalesce(func.sum(q.c.pending), 0)).scalar_subquery()
    return db.execute(select(expense.label('material_expenses'), dues.label('current_outstanding'))).mappings().one()


def site_totals(db, account_id, start, end):
    """All site metrics/breakdowns in one SQL round trip, independent of site/worker count."""
    q = obligations(db, account_id)
    sign = (case((and_(Purchase.date >= start, Purchase.date <= end), 1), else_=0)
            - case((and_(Purchase.cancelled_on >= start, Purchase.cancelled_on <= end), 1), else_=0))
    cash_sign = (case((and_(Payment.date >= start, Payment.date <= end), 1), else_=0)
                - case((and_(Payment.reversed_on >= start, Payment.reversed_on <= end), 1), else_=0))
    expense = select(literal('expense').label('kind'),Purchase.site_id.label('site_id'),literal(0).label('target'),
        literal('').label('name'),func.sum(Purchase.total*sign).label('amount')).where(
        Purchase.account_id==account_id).group_by(Purchase.site_id)
    payments = select(literal('payments'),Allocation.site_id,literal(0),literal(''),func.sum(Allocation.amount*cash_sign)).join(
        Payment,Payment.id==Allocation.payment_id).where(Allocation.account_id==account_id).group_by(Allocation.site_id)
    dues = select(literal('dues'),q.c.site_id,q.c.vendor_id,Vendor.name,func.sum(q.c.pending)).join(
        Vendor,Vendor.id==q.c.vendor_id).group_by(q.c.site_id,q.c.vendor_id,Vendor.name)
    categories = select(literal('category'),Purchase.site_id,Item.category_id,MaterialCategory.name,func.sum(Item.cost*sign)).join(
        Item,Item.purchase_id==Purchase.id).join(MaterialCategory,MaterialCategory.id==Item.category_id).where(
        Purchase.account_id==account_id,Item.account_id==account_id).group_by(Purchase.site_id,Item.category_id,MaterialCategory.name)
    vendors = select(literal('vendor'),Purchase.site_id,Purchase.vendor_id,Vendor.name,func.sum(Purchase.total*sign)).join(
        Vendor,Vendor.id==Purchase.vendor_id).where(Purchase.account_id==account_id).group_by(Purchase.site_id,Purchase.vendor_id,Vendor.name)
    rows=db.execute(union_all(expense,payments,dues,categories,vendors)).mappings()
    result={}
    for row in rows:
        site=result.setdefault(row['site_id'],dict(material_expenses=ZERO,material_payments=ZERO,
            current_vendor_dues=ZERO,material_categories=[],material_vendors=[],outstanding_vendors=[]))
        if row['kind']=='expense':
            site['material_expenses']=row['amount']
        elif row['kind']=='payments':
            site['material_payments']=row['amount']
        elif row['kind']=='dues':
            site['current_vendor_dues']+=row['amount']
            if row['amount']>0:
                site['outstanding_vendors'].append(dict(id=row['target'],name=row['name'],amount=row['amount']))
        elif row['amount']:
            target='material_categories' if row['kind']=='category' else 'material_vendors'
            site[target].append(dict(id=row['target'],name=row['name'],amount=row['amount']))
    for site in result.values():
        for key in ('material_categories','material_vendors','outstanding_vendors'):
            site[key].sort(key=lambda r:(r['name'],r['id']))
    return result
