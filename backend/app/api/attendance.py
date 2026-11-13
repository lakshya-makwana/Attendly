from datetime import date
from decimal import Decimal
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy.orm import Session
from sqlalchemy import desc, or_
from ..core.database import get_db
from ..core.security import get_current_admin
from ..services.demo_guard import demo_write_guard, enforce_demo_quota
from ..core.limits import DEMO_MAX_ATTENDANCE_RECORDS
from ..core.business_date import business_today
from ..models.worker import Worker
from ..models.site import Site
from ..models.attendance import Attendance
from ..schemas.schemas import (
    AttendanceBatchSaveRequest, DailyAttendanceResponse, DailyAttendanceRow,
    AttendanceResponse
)
from ..services.wage_service import resolve_effective_wage, get_worker_wages_map

router = APIRouter(prefix="/attendance", tags=["Attendance"])

@router.get("/by-date", response_model=DailyAttendanceResponse)
def get_daily_attendance(
    target_date: Optional[date] = Query(default=None, alias="date"),
    active_only: bool = Query(default=False),
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin)
):
    account_id = current_admin["account_id"]
    selected_date = target_date or business_today()

    # Existing attendance records for this date scoped to account
    records = db.query(Attendance).filter(
        Attendance.account_id == account_id,
        Attendance.date == selected_date
    ).all()
    record_map = {r.worker_id: r for r in records}

    # Active workers, plus any inactive workers who already have attendance on this date (unless active_only is True)
    # Inactive workers without attendance on selected_date are excluded from new attendance selection
    if active_only:
        workers = db.query(Worker).filter(
            Worker.account_id == account_id,
            Worker.is_active == True
        ).order_by(Worker.name.asc()).all()
    elif record_map:
        workers = db.query(Worker).filter(
            Worker.account_id == account_id,
            or_(Worker.is_active == True, Worker.id.in_(list(record_map.keys())))
        ).order_by(Worker.name.asc()).all()
    else:
        workers = db.query(Worker).filter(
            Worker.account_id == account_id,
            Worker.is_active == True
        ).order_by(Worker.name.asc()).all()

    # Fetch sites belonging to account to map names
    sites = db.query(Site).filter(Site.account_id == account_id).all()
    site_map = {s.id: s.name for s in sites}

    # Load wages for workers on selected date
    wages_map = get_worker_wages_map(db, account_id, (w.id for w in workers))

    rows = []
    total_units = Decimal("0.0")
    marked_cnt = 0

    for w in workers:
        eff_wage = resolve_effective_wage(wages_map.get(w.id, []), selected_date, w.daily_wage)
        rec = record_map.get(w.id)
        if rec:
            marked_cnt += 1
            units = Decimal(str(rec.work_units))
            total_units += units
            rows.append(DailyAttendanceRow(
                worker_id=w.id,
                worker_name=w.name,
                phone=w.phone,
                daily_wage=eff_wage,
                is_active=w.is_active,
                site_id=rec.site_id,
                site_name=site_map.get(rec.site_id) if rec.site_id else None,
                work_units=units,
                notes=rec.notes
            ))
        else:
            rows.append(DailyAttendanceRow(
                worker_id=w.id,
                worker_name=w.name,
                phone=w.phone,
                daily_wage=eff_wage,
                is_active=w.is_active,
                site_id=None,
                site_name=None,
                work_units=None,
                notes=None
            ))

    unmarked_cnt = len(workers) - marked_cnt

    return DailyAttendanceResponse(
        date=selected_date,
        total_workers=len(workers),
        marked_count=marked_cnt,
        unmarked_count=unmarked_cnt,
        total_work_units=total_units,
        workers=rows
    )

@router.post("/batch-save", status_code=status.HTTP_200_OK)
def batch_save_attendance(
    payload: AttendanceBatchSaveRequest,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(demo_write_guard)
):
    account_id = current_admin["account_id"]
    target_date = payload.date
    saved_count = 0
    enforce_demo_quota(db, current_admin, Attendance, DEMO_MAX_ATTENDANCE_RECORDS, "attendance records")

    for item in payload.records:
        # Verify worker belongs to current account
        worker = db.query(Worker).filter(
            Worker.id == item.worker_id,
            Worker.account_id == account_id
        ).first()
        if not worker:
            continue

        existing = db.query(Attendance).filter(
            Attendance.worker_id == item.worker_id,
            Attendance.account_id == account_id,
            Attendance.date == target_date
        ).first()

        units = Decimal(str(item.work_units)).quantize(Decimal("0.1"))

        # Verify site belongs to current account if provided
        site_id_to_save = None
        if units > Decimal("0") and item.site_id:
            site = db.query(Site).filter(
                Site.id == item.site_id,
                Site.account_id == account_id
            ).first()
            if site:
                site_id_to_save = site.id

        if existing:
            existing.work_units = units
            existing.site_id = site_id_to_save
            existing.notes = item.notes
        else:
            new_att = Attendance(
                account_id=account_id,
                worker_id=item.worker_id,
                site_id=site_id_to_save,
                date=target_date,
                work_units=units,
                notes=item.notes
            )
            db.add(new_att)

        saved_count += 1

    db.commit()
    return {"message": f"Successfully saved attendance for {saved_count} workers on {target_date}."}

@router.get("/history", response_model=List[AttendanceResponse])
def get_attendance_history(
    worker_id: Optional[int] = None,
    site_id: Optional[int] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin)
):
    account_id = current_admin["account_id"]
    query = db.query(Attendance).filter(Attendance.account_id == account_id)

    if worker_id:
        # Ensure worker belongs to account
        worker = db.query(Worker).filter(Worker.id == worker_id, Worker.account_id == account_id).first()
        if not worker:
            return []
        query = query.filter(Attendance.worker_id == worker_id)

    if site_id:
        # Ensure site belongs to account
        site = db.query(Site).filter(Site.id == site_id, Site.account_id == account_id).first()
        if not site:
            return []
        query = query.filter(Attendance.site_id == site_id)

    if start_date:
        query = query.filter(Attendance.date >= start_date)
    if end_date:
        query = query.filter(Attendance.date <= end_date)

    return query.order_by(desc(Attendance.date), desc(Attendance.created_at)).limit(200).all()

@router.delete("/{attendance_id}", status_code=status.HTTP_200_OK)
def delete_attendance(
    attendance_id: int,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(demo_write_guard)
):
    account_id = current_admin["account_id"]
    rec = db.query(Attendance).filter(
        Attendance.id == attendance_id,
        Attendance.account_id == account_id
    ).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Attendance record not found")
    db.delete(rec)
    db.commit()
    return {"message": "Attendance record deleted"}
