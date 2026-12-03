"""Authenticated materials API. All mutations commit once, including request deduplication."""
import calendar
from datetime import date, timedelta
from typing import Annotated
from fastapi import APIRouter, Depends, Header, Query
from sqlalchemy import select, func, case, or_, union_all, literal
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session
from ..core.database import get_db
from ..core.security import get_current_admin
from ..core.business_date import business_today
from ..models.admin import AdminSettings
from ..models.site import Site
from ..models.materials import (MaterialCategory as Category, Vendor, MaterialPurchase as Purchase,
    MaterialPurchaseItem as Item, VendorOpeningBalance as Opening, VendorPayment as Payment,
    VendorPaymentAllocation as Allocation)
from ..schemas.materials import (CategoryInput, VendorInput, VendorCreateInput, PurchaseInput, PaymentInput,
    OpeningInput, CorrectionInput, PurchaseCorrection, OpeningCorrection)
from ..services import materials as ledger
from ..services.demo_guard import demo_write_guard, enforce_demo_quota

router = APIRouter(prefix='/materials', tags=['Materials'])
DB = Annotated[Session, Depends(get_db)]
Read = Annotated[dict, Depends(get_current_admin)]
Write = Annotated[dict, Depends(demo_write_guard)]
Key = Annotated[str, Header(alias='Idempotency-Key', min_length=16, max_length=64, pattern=r'^[A-Za-z0-9_-]+$')]


def commit(db):
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        ledger.fail('This entry conflicts with an existing record. Refresh and check for duplicates.', 409)


def transaction(db, action):
    try:
        result = action()
        commit(db)
        return result
    except IntegrityError:
        db.rollback()
        ledger.fail('This entry conflicts with existing records', 409)
    except OperationalError:
        db.rollback()
        ledger.fail('The ledger is busy or temporarily unavailable. Please retry with the same information.', 503)


def lock_account(db, admin):
    db.query(AdminSettings).filter_by(id=admin['account_id']).with_for_update().one()


@router.get('/categories')
def categories(db: DB, admin: Read):
    # Available for existing and future accounts; default identity survives renaming.
    ledger.seed_categories(db, admin['account_id'])
    commit(db)
    return [ledger.serialize(r) for r in db.query(Category).filter_by(account_id=admin['account_id']).order_by(Category.name)]


@router.post('/categories', status_code=201)
def add_category(data: CategoryInput, db: DB, admin: Write):
    def action():
        lock_account(db, admin)
        ledger.seed_categories(db,admin['account_id'])
        enforce_demo_quota(db, admin, Category, 30, 'material categories')
        row = Category(account_id=admin['account_id'], **data.model_dump())
        db.add(row)
        db.flush()
        return ledger.serialize(row)
    return transaction(db, action)


@router.put('/categories/{resource_id}')
def edit_category(resource_id: int, data: CategoryInput, db: DB, admin: Write):
    def action():
        lock_account(db, admin)
        row = ledger.owned(db, Category, admin['account_id'], resource_id)
        for key, value in data.model_dump().items():
            setattr(row, key, value)
        db.flush()
        return ledger.serialize(row)
    return transaction(db, action)


@router.get('/vendors')
def vendors(db: DB, admin: Read, search: str = Query('', max_length=150), active_only: bool = False,
            offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=200)):
    account_id = admin['account_id']
    query = db.query(Vendor).filter_by(account_id=account_id)
    if active_only:
        query = query.filter(Vendor.is_active.is_(True))
    if search:
        query = query.filter(Vendor.name.ilike('%' + search.replace('%', r'\%').replace('_', r'\_') + '%'))
    totals = ledger.vendor_summary(db, account_id)
    return dict(total=query.count(), active_vendors=db.query(Vendor).filter_by(account_id=account_id, is_active=True).count(),
        current_outstanding=ledger.outstanding(db, account_id),
        rows=[dict(**ledger.serialize(r), summary=totals.get(r.id, {})) for r in query.order_by(Vendor.name, Vendor.id).offset(offset).limit(limit)])


@router.post('/vendors', status_code=201)
def add_vendor(data: VendorCreateInput, db: DB, admin: Write,
               key: Annotated[str | None,Header(alias='Idempotency-Key',min_length=16,max_length=64,pattern=r'^[A-Za-z0-9_-]+$')]=None):
    def action():
        def create():
            lock_account(db, admin)
            enforce_demo_quota(db, admin, Vendor, 50, 'vendors')
            row = Vendor(account_id=admin['account_id'], **data.model_dump(exclude={'opening_balances'}))
            db.add(row)
            db.flush()
            for opening in data.opening_balances:
                ledger.create_opening(db,admin,OpeningInput(vendor_id=row.id,**opening.model_dump()))
            return row
        if data.opening_balances:
            if not key:
                ledger.fail('An Idempotency-Key is required when recording existing dues',422)
            row=ledger.financial_write(db,admin,key,'vendor-opening',data,Vendor,create)
        else:
            row=create()
        return ledger.serialize(row)
    return transaction(db, action)


@router.put('/vendors/{resource_id}')
def edit_vendor(resource_id: int, data: VendorInput, db: DB, admin: Write):
    def action():
        lock_account(db, admin)
        row = ledger.owned(db, Vendor, admin['account_id'], resource_id)
        for key, value in data.model_dump().items():
            setattr(row, key, value)
        db.flush()
        return ledger.serialize(row)
    return transaction(db, action)


def period(start, end, year, month):
    today = business_today()
    y, m = year or today.year, month or today.month
    first = start or date(y, m, 1)
    last = end or date(y, m, calendar.monthrange(y, m)[1])
    if first > last or first < date(2000, 1, 1) or last > date(2100, 12, 31):
        ledger.fail('Invalid date range')
    return first, last


@router.get('/purchases')
def purchases(db: DB, admin: Read, year: int | None = Query(None, ge=2000, le=2100),
              month: int | None = Query(None, ge=1, le=12), start: date | None = None, end: date | None = None,
              site_id: int | None = None, vendor_id: int | None = None, category_id: int | None = None,
              status: str | None = Query(None, pattern='^(Paid|Pending|Partially paid)$'),
              search: str = Query('', max_length=150), offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=200)):
    account_id = admin['account_id']
    first, last = period(start, end, year, month)
    for model, identity in ((Site, site_id), (Vendor, vendor_id), (Category, category_id)):
        if identity:
            ledger.owned(db, model, account_id, identity)
    q = ledger.obligations(db, account_id, vendor_id=vendor_id, site_id=site_id)
    query = db.query(Purchase, Vendor.name, Site.name, q.c.paid, q.c.pending).join(q,
        (q.c.kind == 'purchase') & (q.c.id == Purchase.id)).join(Vendor, Vendor.id == Purchase.vendor_id).join(Site, Site.id == Purchase.site_id).filter(
        Purchase.account_id == account_id, Purchase.date >= first, Purchase.date <= last)
    if category_id:
        query = query.filter(Purchase.id.in_(select(Item.purchase_id).where(Item.account_id == account_id, Item.category_id == category_id)))
    if search:
        term = '%' + search.replace('%', r'\%').replace('_', r'\_') + '%'
        query = query.filter(or_(Purchase.invoice.ilike(term), Vendor.name.ilike(term), Purchase.notes.ilike(term),
            Purchase.id.in_(select(Item.purchase_id).where(Item.account_id == account_id, Item.category_name.ilike(term)))))
    if status == 'Paid':
        query = query.filter(q.c.pending == 0)
    elif status == 'Pending':
        query = query.filter(q.c.paid == 0, q.c.pending > 0)
    elif status == 'Partially paid':
        query = query.filter(q.c.paid > 0, q.c.pending > 0)
    filtered = query.subquery()
    totals = db.execute(select(func.coalesce(func.sum(filtered.c.total), 0), func.coalesce(func.sum(filtered.c.paid), 0),
                              func.coalesce(func.sum(filtered.c.pending), 0))).one()
    rows = query.order_by(Purchase.date.desc(), Purchase.id.desc()).offset(offset).limit(limit).all()
    ids = [r[0].id for r in rows]
    item_map = {}
    for item in db.query(Item).filter(Item.account_id == account_id, Item.purchase_id.in_(ids)).order_by(Item.id):
        item_map.setdefault(item.purchase_id, []).append(ledger.serialize(item))
    return dict(total=query.count(), summary=dict(purchases=totals[0], paid=totals[1], pending=totals[2],
        current_outstanding=ledger.outstanding(db, account_id)),
        rows=[dict(**ledger.serialize(p), vendor=v, site=s, paid=paid, pending=pending,
            status=ledger.payment_status(p.total, paid), items=item_map.get(p.id, [])) for p, v, s, paid, pending in rows])


@router.post('/purchases', status_code=201)
def add_purchase(data: PurchaseInput, db: DB, admin: Write, key: Key):
    def action():
        row = ledger.financial_write(db, admin, key, 'purchase', data, Purchase,
                                    lambda: ledger.create_purchase(db, admin, data))
        return ledger.purchase_details(db, admin['account_id'], row)
    return transaction(db, action)


@router.get('/purchases/{resource_id}')
def purchase_detail(resource_id: int, db: DB, admin: Read):
    return ledger.purchase_details(db, admin['account_id'], ledger.owned(db, Purchase, admin['account_id'], resource_id))


@router.post('/purchases/{resource_id}/correct')
def correct_purchase(resource_id: int, data: PurchaseCorrection, db: DB, admin: Write, key: Key):
    def action():
        def correct():
            old = ledger.owned(db, Purchase, admin['account_id'], resource_id)
            ledger.cancel_obligation(db, admin['account_id'], old, data.reason)
            if data.replacement:
                if data.replacement.date != business_today():
                    ledger.fail('Replacement purchases use today’s date to preserve historical closing balances')
                return ledger.create_purchase(db, admin, data.replacement, replaces_id=old.id)
            return old
        row = ledger.financial_write(db, admin, key, f'purchase-correct-{resource_id}', data, Purchase, correct)
        return ledger.purchase_details(db, admin['account_id'], row)
    return transaction(db, action)


@router.post('/openings', status_code=201)
def add_opening(data: OpeningInput, db: DB, admin: Write, key: Key):
    return transaction(db, lambda: ledger.serialize(ledger.financial_write(db, admin, key, 'opening', data, Opening,
                                                        lambda: ledger.create_opening(db, admin, data))))


@router.post('/openings/{resource_id}/correct')
def correct_opening(resource_id: int, data: OpeningCorrection, db: DB, admin: Write, key: Key):
    def action():
        def correct():
            old = ledger.owned(db, Opening, admin['account_id'], resource_id)
            ledger.cancel_obligation(db, admin['account_id'], old, data.reason)
            if data.replacement:
                if data.replacement.date != business_today():
                    ledger.fail('Replacement opening balances use today’s date')
                return ledger.create_opening(db, admin, data.replacement, replaces_id=old.id)
            return old
        return ledger.serialize(ledger.financial_write(db, admin, key, f'opening-correct-{resource_id}', data, Opening, correct))
    return transaction(db, action)


@router.post('/payments/preview')
def preview_payment(data: PaymentInput, db: DB, admin: Read):
    return dict(allocations=ledger.allocation_plan(db, admin['account_id'], data), total=data.total)


@router.post('/payments', status_code=201)
def add_payment(data: PaymentInput, db: DB, admin: Write, key: Key):
    return transaction(db, lambda: ledger.serialize(ledger.financial_write(db, admin, key, 'payment', data, Payment,
                                                        lambda: ledger.create_payment(db, admin, data))))


@router.post('/payments/{resource_id}/reverse')
def reverse_payment(resource_id: int, data: CorrectionInput, db: DB, admin: Write, key: Key):
    def action():
        def reverse():
            row = ledger.owned(db, Payment, admin['account_id'], resource_id)
            if row.reversed_on:
                ledger.fail('This payment has already been reversed', 409)
            row.reversed_on = business_today()
            row.correction_reason = data.reason
            db.flush()
            return row
        return ledger.serialize(ledger.financial_write(db, admin, key, f'payment-reverse-{resource_id}', data, Payment, reverse))
    return transaction(db, action)


@router.get('/vendors/{resource_id}')
def vendor_detail(resource_id: int, db: DB, admin: Read):
    account_id = admin['account_id']
    row = ledger.owned(db, Vendor, account_id, resource_id)
    q = ledger.obligations(db, account_id, vendor_id=resource_id)
    aggregates = select(q.c.site_id, func.sum(q.c.total).label('total'),
        func.sum(q.c.paid).label('paid'), func.sum(q.c.pending).label('pending'),
        func.sum(case((q.c.kind == 'opening', q.c.total), else_=0)).label('opening'),
        func.sum(case((q.c.kind == 'purchase', q.c.total), else_=0)).label('purchases'))
    aggregates = aggregates.group_by(q.c.site_id).subquery()
    history_sites = union_all(select(Purchase.site_id).where(Purchase.account_id==account_id,Purchase.vendor_id==resource_id),
        select(Opening.site_id).where(Opening.account_id==account_id,Opening.vendor_id==resource_id)).subquery()
    sections = db.execute(select(Site.id.label('site_id'),Site.name.label('site'),
        *(func.coalesce(aggregates.c[k],0).label(k) for k in ('total','paid','pending','opening','purchases')))
        .outerjoin(aggregates,aggregates.c.site_id==Site.id).where(Site.account_id==account_id,
            Site.id.in_(select(history_sites.c.site_id))).order_by(Site.name,Site.id)).mappings().all()
    totals=ledger.vendor_summary(db,account_id,resource_id).get(resource_id,{})
    totals['sites']=len(sections)
    return dict(**ledger.serialize(row), sites=[dict(s) for s in sections],summary=totals)


@router.get('/vendors/{resource_id}/obligations')
def vendor_obligations(resource_id: int, db: DB, admin: Read, site_id: int | None = None,
                       offset: int = Query(0, ge=0), limit: int = Query(100, ge=1, le=200),
                       start: date | None = None, end: date | None = None,
                       include_cancelled: bool = False,
                       status: str | None = Query(None, pattern='^(Paid|Pending|Partially paid)$')):
    account_id = admin['account_id']
    ledger.owned(db, Vendor, account_id, resource_id)
    if site_id:
        ledger.owned(db, Site, account_id, site_id)
    q = ledger.obligations(db, account_id, vendor_id=resource_id, site_id=site_id)
    if include_cancelled:
        history=[select(q)]
        for model,kind in ((Purchase,'purchase'),(Opening,'opening')):
            conditions=[model.account_id==account_id,model.vendor_id==resource_id,model.cancelled_on.isnot(None)]
            if site_id:
                conditions.append(model.site_id==site_id)
            history.append(select(literal(kind).label('kind'),model.id,model.vendor_id,model.site_id,model.date,
                model.total,literal(0).label('paid'),literal(0).label('pending')).where(*conditions))
        q=union_all(*history).subquery()
    query = select(q)
    if start:
        query = query.where(q.c.date >= start)
    if end:
        query = query.where(q.c.date <= end)
    if start and end and start > end:
        ledger.fail('Invalid date range')
    if status and include_cancelled:
        query=query.where(or_(
            (q.c.kind=='purchase') & q.c.id.in_(select(Purchase.id).where(Purchase.account_id==account_id,Purchase.cancelled_on.is_(None))),
            (q.c.kind=='opening') & q.c.id.in_(select(Opening.id).where(Opening.account_id==account_id,Opening.cancelled_on.is_(None)))))
    if status == 'Paid':
        query = query.where(q.c.pending == 0)
    elif status == 'Pending':
        query = query.where(q.c.paid == 0, q.c.pending > 0)
    elif status == 'Partially paid':
        query = query.where(q.c.paid > 0, q.c.pending > 0)
    rows = [dict(r) for r in db.execute(query.order_by(q.c.date.desc(), q.c.kind, q.c.id).offset(offset).limit(limit)).mappings()]
    purchases = {r.id: r for r in db.query(Purchase).filter(Purchase.account_id == account_id, Purchase.id.in_([r['id'] for r in rows if r['kind'] == 'purchase']))}
    openings = {r.id: r for r in db.query(Opening).filter(Opening.account_id == account_id, Opening.id.in_([r['id'] for r in rows if r['kind'] == 'opening']))}
    item_map = {}
    for item in db.query(Item).filter(Item.account_id == account_id, Item.purchase_id.in_(purchases)).order_by(Item.id):
        item_map.setdefault(item.purchase_id, []).append(ledger.serialize(item))
    for row in rows:
        original = purchases[row['id']] if row['kind'] == 'purchase' else openings[row['id']]
        row.update(invoice=getattr(original, 'invoice', ''), notes=original.notes,cancelled_on=original.cancelled_on,
                   correction_reason=original.correction_reason,
                   status='Cancelled' if original.cancelled_on else ledger.payment_status(row['total'], row['paid']),
                   items=item_map.get(row['id'], []) if row['kind']=='purchase' else [])
    return rows


@router.get('/vendors/{resource_id}/payments')
def payment_history(resource_id: int, db: DB, admin: Read, offset: int = Query(0, ge=0),
                    limit: int = Query(50, ge=1, le=200), site_id: int | None = None,
                    start: date | None = None, end: date | None = None):
    account_id = admin['account_id']
    ledger.owned(db, Vendor, account_id, resource_id)
    query = db.query(Payment).filter_by(account_id=account_id, vendor_id=resource_id)
    if site_id:
        ledger.owned(db, Site, account_id, site_id)
        query = query.filter(Payment.id.in_(select(Allocation.payment_id).where(Allocation.account_id == account_id, Allocation.site_id == site_id)))
    if start or end:
        first,last=start or date(2000,1,1),end or date(2100,12,31)
        if first>last:
            ledger.fail('Invalid date range')
        query=query.filter(or_((Payment.date>=first)&(Payment.date<=last),
                              (Payment.reversed_on>=first)&(Payment.reversed_on<=last)))
    rows = query.order_by(Payment.date.desc(), Payment.id.desc()).offset(offset).limit(limit).all()
    allocations = {}
    for a, site in db.query(Allocation, Site.name).join(Site, Allocation.site_id == Site.id).filter(
            Allocation.account_id == account_id, Allocation.payment_id.in_([r.id for r in rows])):
        allocations.setdefault(a.payment_id, []).append(dict(**ledger.serialize(a), site=site))
    return dict(total=query.count(), rows=[dict(**ledger.serialize(p), allocations=allocations.get(p.id, [])) for p in rows])


@router.get('/summary')
def summary(db: DB, admin: Read, year: int = Query(..., ge=2000, le=2100), month: int = Query(..., ge=1, le=12),
            site_id: int | None = None):
    if site_id:
        ledger.owned(db, Site, admin['account_id'], site_id)
    first, last = period(None, None, year, month)
    return ledger.period_summary(db, admin['account_id'], first, last, site_id)


@router.get('/reports')
def report(db: DB, admin: Read, start: date | None = None, end: date | None = None,
           year: int | None = Query(None,ge=2000,le=2100),month: int | None = Query(None,ge=1,le=12),
           vendor_id: int | None = None,site_id: int | None = None):
    from ..services.material_reports import report_data, labour_expense
    first,last=period(start,end,year,month)
    data=report_data(db,admin['account_id'],first,last,vendor_id,site_id)
    if not vendor_id:
        data['labour_expenses']=labour_expense(db,admin['account_id'],first,last,site_id)
        data['combined_expenses']=data['labour_expenses']+data['material_expenses']
        totals=ledger.site_totals(db,admin['account_id'],first,last)
        data['site_breakdowns']={k:v for k,v in totals.items() if not site_id or k==site_id}
    return data


@router.get('/sites-overview')
def material_sites(db: DB, admin: Read):
    """Aggregate obligations before items so multi-item invoices cannot multiply money."""
    account_id = admin['account_id']
    q = ledger.obligations(db, account_id)
    totals = select(q.c.site_id,
        func.sum(case((q.c.kind == 'purchase', q.c.total), else_=0)).label('purchases'),
        func.sum(q.c.pending).label('pending'),
        func.count(func.distinct(q.c.vendor_id)).label('vendors'),
        func.sum(case((q.c.kind == 'purchase', 1), else_=0)).label('purchase_count')
    ).group_by(q.c.site_id).subquery()
    counts = select(Purchase.site_id,func.count(func.distinct(Item.category_id)).label('materials')).join(
        Item,Item.purchase_id == Purchase.id).where(Purchase.account_id == account_id,
        Item.account_id == account_id,Purchase.cancelled_on.is_(None),Purchase.date <= business_today()).group_by(Purchase.site_id).subquery()
    rows = db.execute(select(Site.id,Site.name,Site.is_active,
        func.coalesce(totals.c.purchases,0).label('purchases'),func.coalesce(totals.c.pending,0).label('pending'),
        func.coalesce(totals.c.vendors,0).label('vendors'),func.coalesce(totals.c.purchase_count,0).label('purchase_count'),
        func.coalesce(counts.c.materials,0).label('materials')).outerjoin(totals,totals.c.site_id == Site.id).outerjoin(
        counts,counts.c.site_id == Site.id).where(Site.account_id == account_id).order_by(Site.name,Site.id)).mappings()
    return [dict(r) for r in rows]
