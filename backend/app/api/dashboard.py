from datetime import date
import calendar
from decimal import Decimal
from typing import Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session, selectinload
from sqlalchemy import extract
from ..core.database import get_db
from ..core.security import get_current_admin
from ..core.business_date import business_today
from ..models.worker import Worker
from ..models.site import Site
from ..models.attendance import Attendance
from ..models.advance import Advance
from ..schemas.schemas import DashboardMetricsResponse, DashboardOverviewResponse, DashboardSiteSummary, SiteSummaryItem
from .analytics import build_site_analytics

router = APIRouter(prefix="/dashboard", tags=["Dashboard"])

@router.get("", response_model=DashboardMetricsResponse)
def get_dashboard_metrics(
    year: Optional[int] = Query(None, ge=2000, le=2100),
    month: Optional[int] = Query(None, ge=1, le=12),
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin)
):
    today = business_today()
    # Month figures (gross, advances, net) follow the month selected on the dashboard, defaulting to the
    # current month like /sites/analytics. "Today" figures always describe today.
    return build_dashboard_metrics(db, current_admin["account_id"], today, year or today.year, month or today.month)


@router.get("/overview", response_model=DashboardOverviewResponse)
def get_dashboard_overview(
    year: Optional[int] = Query(None, ge=2000, le=2100),
    month: Optional[int] = Query(None, ge=1, le=12),
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin)
):
    """
    Everything the Dashboard screen shows, in one request: the dashboard metrics (as GET /dashboard) plus a
    per-site summary for the same month (as GET /sites/analytics, without the per-worker and per-date
    detail the Dashboard never displays). Both parts come from the same functions as those endpoints.
    """
    account_id = current_admin["account_id"]
    today = business_today()
    target_year, target_month = year or today.year, month or today.month
    metrics = build_dashboard_metrics(db, account_id, today, target_year, target_month)
    analytics = build_site_analytics(db, account_id, target_year, target_month)
    return DashboardOverviewResponse(
        **metrics.model_dump(),
        site_summary=DashboardSiteSummary(
            total_sites_used=analytics.total_sites_used,
            total_unique_workers=analytics.total_unique_workers,
            total_work_units=analytics.total_work_units,
            total_labour_expense=analytics.total_labour_expense,
            sites=[SiteSummaryItem(**site.model_dump(exclude={"workers"})) for site in analytics.sites],
        ),
    )


def build_dashboard_metrics(db: Session, account_id: int, today: date, target_year: int,
                            target_month: int) -> DashboardMetricsResponse:
    """Dashboard figures: "today" counts for `today` (India date) and money totals for the target month."""
    # Active workers and sites scoped to account
    active_workers_count = db.query(Worker).filter(
        Worker.account_id == account_id,
        Worker.is_active == True
    ).count()
    active_sites_count = db.query(Site).filter(
        Site.account_id == account_id,
        Site.is_active == True
    ).count()

    # Today's attendance records scoped to account
    today_records = db.query(Attendance).filter(
        Attendance.account_id == account_id,
        Attendance.date == today
    ).all()
    today_marked_count = len(today_records)
    today_unmarked_count = max(0, active_workers_count - today_marked_count)
    today_work_units = sum((Decimal(str(a.work_units)) for a in today_records), Decimal("0.0"))

    # Selected month's financial calculations scoped to account
    month_attendances = db.query(Attendance).join(Worker, Attendance.worker_id == Worker.id).options(
        selectinload(Attendance.worker)
    ).filter(
        Attendance.account_id == account_id,
        Worker.account_id == account_id,
        extract("year", Attendance.date) == target_year,
        extract("month", Attendance.date) == target_month
    ).all()

    unique_worker_ids = {att.worker_id for att in month_attendances}
    from ..services.wage_service import resolve_effective_wage, get_worker_wages_map
    wages_map = get_worker_wages_map(db, account_id, unique_worker_ids)

    current_month_gross = Decimal("0.00")
    for att in month_attendances:
        eff_rate = resolve_effective_wage(wages_map.get(att.worker_id, []), att.date, att.worker.daily_wage)
        current_month_gross += Decimal(str(att.work_units)) * eff_rate

    month_advances = db.query(Advance).filter(
        Advance.account_id == account_id,
        extract("year", Advance.date) == target_year,
        extract("month", Advance.date) == target_month
    ).all()

    current_month_advances = sum((a.amount for a in month_advances), Decimal("0.00"))
    current_month_net = current_month_gross - current_month_advances
    from ..services.materials import dashboard_totals
    material = dashboard_totals(db, account_id, date(target_year, target_month, 1),
                               date(target_year, target_month, calendar.monthrange(target_year, target_month)[1]))

    return DashboardMetricsResponse(
        current_month_material_expenses=material['material_expenses'],
        current_vendor_outstanding=material['current_outstanding'],
        today=today,
        active_workers=active_workers_count,
        active_sites=active_sites_count,
        today_marked_workers=today_marked_count,
        today_unmarked_workers=today_unmarked_count,
        today_total_work_units=today_work_units,
        month_name=date(target_year, target_month, 1).strftime("%B %Y"),
        current_month_gross=current_month_gross,
        current_month_advances=current_month_advances,
        current_month_net=current_month_net
    )
