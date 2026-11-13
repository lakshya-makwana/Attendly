from datetime import date
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session, selectinload
from sqlalchemy import desc
from ..core.database import get_db
from ..core.security import get_current_admin
from ..services.demo_guard import demo_write_guard, enforce_demo_quota
from ..core.limits import DEMO_MAX_ADVANCES
from ..models.worker import Worker
from ..models.advance import Advance
from ..schemas.schemas import AdvanceCreate, AdvanceResponse

router = APIRouter(prefix="/advances", tags=["Advances"])

@router.get("", response_model=List[AdvanceResponse])
def get_advances(
    worker_id: Optional[int] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin)
):
    account_id = current_admin["account_id"]
    query = db.query(Advance).options(
        selectinload(Advance.worker)
    ).join(Worker, Advance.worker_id == Worker.id).filter(
        Advance.account_id == account_id,
        Worker.account_id == account_id
    )
    if worker_id:
        worker = db.query(Worker).filter(Worker.id == worker_id, Worker.account_id == account_id).first()
        if not worker:
            return []
        query = query.filter(Advance.worker_id == worker_id)
    if start_date:
        query = query.filter(Advance.date >= start_date)
    if end_date:
        query = query.filter(Advance.date <= end_date)

    advances = query.order_by(desc(Advance.date), desc(Advance.created_at)).all()
    result = []
    for a in advances:
        result.append(AdvanceResponse(
            id=a.id,
            worker_id=a.worker_id,
            worker_name=a.worker.name if a.worker else "Unknown",
            amount=a.amount,
            date=a.date,
            note=a.note,
            created_at=a.created_at
        ))
    return result

@router.post("", response_model=AdvanceResponse, status_code=status.HTTP_201_CREATED)
def record_advance(
    advance_in: AdvanceCreate,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(demo_write_guard)
):
    account_id = current_admin["account_id"]
    worker = db.query(Worker).filter(
        Worker.id == advance_in.worker_id,
        Worker.account_id == account_id
    ).first()
    if not worker:
        raise HTTPException(status_code=404, detail="Worker not found")
    enforce_demo_quota(db, current_admin, Advance, DEMO_MAX_ADVANCES, "advance records")

    adv = Advance(
        account_id=account_id,
        worker_id=advance_in.worker_id,
        amount=advance_in.amount,
        date=advance_in.date,
        note=advance_in.note.strip() if advance_in.note else None
    )
    db.add(adv)
    db.commit()
    db.refresh(adv)

    return AdvanceResponse(
        id=adv.id,
        worker_id=adv.worker_id,
        worker_name=worker.name,
        amount=adv.amount,
        date=adv.date,
        note=adv.note,
        created_at=adv.created_at
    )

@router.delete("/{advance_id}", status_code=status.HTTP_200_OK)
def delete_advance(
    advance_id: int,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(demo_write_guard)
):
    account_id = current_admin["account_id"]
    adv = db.query(Advance).filter(
        Advance.id == advance_id,
        Advance.account_id == account_id
    ).first()
    if not adv:
        raise HTTPException(status_code=404, detail="Advance transaction not found")

    db.delete(adv)
    db.commit()
    return {"message": "Advance record deleted successfully"}
