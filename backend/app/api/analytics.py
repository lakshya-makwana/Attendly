import calendar
from datetime import date
from decimal import Decimal
from typing import Optional, List, Dict
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session, contains_eager
from sqlalchemy import extract
from ..core.database import get_db
from ..core.security import get_current_admin
from ..core.business_date import business_today
from ..models.worker import Worker
from ..models.site import Site
from ..models.attendance import Attendance
from ..schemas.schemas import (
    MonthlySiteAnalyticsResponse, SiteAnalyticsItem, SiteWorkerDetail, SiteDateWorkDetail,
    WageRateBreakdown
)
from ..services.wage_service import (
    resolve_effective_wage,
    get_worker_wages_map,
    compute_wage_breakdown
)

router = APIRouter(prefix="/sites/analytics", tags=["Site Analytics"])

@router.get("", response_model=MonthlySiteAnalyticsResponse)
def get_site_monthly_analytics(
    year: Optional[int] = Query(None, ge=2000, le=2100),
    month: Optional[int] = Query(None, ge=1, le=12),
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin)
):
    today = business_today()
    return build_site_analytics(db, current_admin["account_id"], year or today.year, month or today.month)


def build_site_analytics(db: Session, account_id: int, target_year: int, target_month: int) -> MonthlySiteAnalyticsResponse:
    """
    Per-site labour report for one calendar month of one account (also used by the dashboard overview).
    Uses effective-dated wage rates for every attendance date. Three queries: sites, attendance with
    workers, wage history.
    """
    _, last_day = calendar.monthrange(target_year, target_month)
    end_d = date(target_year, target_month, last_day)
    from ..services.materials import site_totals
    materials = site_totals(db, account_id, date(target_year, target_month, 1), end_d)

    # All sites belonging to account (active and inactive, to preserve historical view)
    sites = db.query(Site).filter(Site.account_id == account_id).order_by(Site.name.asc()).all()

    # Query attendance records for target year and month where site_id is not null and work_units > 0
    # contains_eager fills att.worker from this same join (one query instead of one lazy load per worker).
    attendances = db.query(Attendance).join(Worker, Attendance.worker_id == Worker.id).options(
        contains_eager(Attendance.worker)
    ).filter(
        Attendance.account_id == account_id,
        Worker.account_id == account_id,
        Attendance.site_id.isnot(None),
        Attendance.work_units > Decimal("0"),
        extract("year", Attendance.date) == target_year,
        extract("month", Attendance.date) == target_month
    ).order_by(Attendance.date.asc()).all()

    # Preload worker wages for all involved workers in one query
    unique_worker_ids = {att.worker_id for att in attendances}
    wages_map = get_worker_wages_map(db, account_id, unique_worker_ids)

    # Group attendances by site_id -> list of attendance
    site_att_map: Dict[int, List[Attendance]] = {}
    for att in attendances:
        site_att_map.setdefault(att.site_id, []).append(att)

    site_items = []
    overall_total_work_units = Decimal("0.0")
    overall_total_expense = Decimal("0.00")
    all_unique_worker_ids = set()
    sites_used_count = 0

    for s in sites:
        att_list = site_att_map.get(s.id, [])

        # Group by worker_id for this site
        worker_records: Dict[int, List[Attendance]] = {}
        for a in att_list:
            worker_records.setdefault(a.worker_id, []).append(a)
            all_unique_worker_ids.add(a.worker_id)

        site_work_units = Decimal("0.0")
        site_expense = Decimal("0.00")
        workers_detail_list = []

        for w_id, w_atts in worker_records.items():
            worker = w_atts[0].worker
            w_wages = wages_map.get(worker.id, [])
            w_units = sum((Decimal(str(a.work_units)) for a in w_atts), Decimal("0.0"))
            w_expense = Decimal("0.00")
            dates_worked = []

            for a in w_atts:
                a_units = Decimal(str(a.work_units))
                eff_rate = resolve_effective_wage(w_wages, a.date, worker.daily_wage)
                a_earned = a_units * eff_rate
                w_expense += a_earned
                dates_worked.append(SiteDateWorkDetail(
                    date=a.date,
                    work_units=a_units,
                    daily_wage=eff_rate,
                    wage_earned=a_earned
                ))

            site_work_units += w_units
            site_expense += w_expense

            breakdown_raw = compute_wage_breakdown(w_atts, w_wages, worker.daily_wage)
            wage_breakdown = [
                WageRateBreakdown(
                    rate=b["rate"],
                    work_units=b["work_units"],
                    earnings=b["earnings"]
                ) for b in breakdown_raw
            ]

            display_wage = resolve_effective_wage(w_wages, end_d, worker.daily_wage)

            workers_detail_list.append(SiteWorkerDetail(
                worker_id=worker.id,
                worker_name=worker.name,
                daily_wage=display_wage,
                work_units=w_units,
                labour_expense=w_expense,
                wage_breakdown=wage_breakdown,
                dates_worked=dates_worked
            ))

        # Sort workers within site by labour expense descending
        workers_detail_list.sort(key=lambda w: w.labour_expense, reverse=True)

        if len(att_list) > 0:
            sites_used_count += 1

        overall_total_work_units += site_work_units
        overall_total_expense += site_expense

        site_items.append(SiteAnalyticsItem(
            **materials.get(s.id, {}),
            combined_expenses=site_expense + materials.get(s.id, {}).get('material_expenses', Decimal('0')),
            site_id=s.id,
            site_name=s.name,
            address=s.address,
            is_active=s.is_active,
            unique_worker_count=len(worker_records),
            total_work_units=site_work_units,
            total_labour_expense=site_expense,
            workers=workers_detail_list
        ))

    # Sort sites: sites with activity first, then by labour expense descending
    site_items.sort(key=lambda s: (s.total_work_units > 0, s.total_labour_expense), reverse=True)

    target_date = date(target_year, target_month, 1)
    month_name = target_date.strftime("%B %Y")

    return MonthlySiteAnalyticsResponse(
        material_expenses=sum((s.material_expenses for s in site_items), Decimal('0')),
        material_payments=sum((s.material_payments for s in site_items), Decimal('0')),
        current_vendor_dues=sum((s.current_vendor_dues for s in site_items), Decimal('0')),
        combined_expenses=sum((s.combined_expenses for s in site_items), Decimal('0')),
        year=target_year,
        month=target_month,
        month_name=month_name,
        total_sites_used=sites_used_count,
        total_unique_workers=len(all_unique_worker_ids),
        total_work_units=overall_total_work_units,
        total_labour_expense=overall_total_expense,
        sites=site_items
    )
