from datetime import date, datetime
from decimal import Decimal
from typing import Optional, List
from pydantic import BaseModel, Field, field_validator
from pydantic_core import PydanticCustomError

from ..core.limits import MAX_ADVANCE_AMOUNT, MAX_ATTENDANCE_BATCH, MAX_DAILY_WAGE
from ..core.mpin_policy import RESERVED_MPIN_MESSAGE, is_reserved_mpin

# --- Auth Schemas ---
class LoginMPINRequest(BaseModel):
    mpin: str = Field(..., min_length=4, max_length=6, description="4 or 6 digit numeric MPIN")
    device_token: Optional[str] = Field(None, max_length=128, description="Trusted-device token from an earlier login")

    @field_validator("mpin")
    @classmethod
    def validate_numeric(cls, v: str) -> str:
        v = v.strip()
        if not v.isdigit():
            raise ValueError("MPIN must contain only numeric digits")
        return v

class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    app_title: str = "Attendly"
    is_demo: bool = False
    device_token: Optional[str] = None  # MPIN logins only: keep it and send it with the next login

class ChangeMPINRequest(BaseModel):
    current_mpin: str
    new_mpin: str = Field(..., min_length=4, max_length=6)

    @field_validator("new_mpin")
    @classmethod
    def validate_numeric(cls, v: str) -> str:
        v = v.strip()
        if not v.isdigit():
            raise ValueError("New MPIN must contain only numeric digits")
        if is_reserved_mpin(v):
            raise PydanticCustomError("reserved_mpin", RESERVED_MPIN_MESSAGE)
        return v

# --- Wage Breakdown & History Schemas ---
class WageRateBreakdown(BaseModel):
    rate: Decimal
    work_units: Decimal
    earnings: Decimal

class WorkerWageHistoryCreate(BaseModel):
    daily_wage: Decimal = Field(..., ge=0, le=MAX_DAILY_WAGE, description="Daily wage in rupees")
    effective_from: date = Field(..., description="Date from which this wage rate is effective")

class WorkerWageHistoryResponse(BaseModel):
    id: int
    worker_id: int
    daily_wage: Decimal
    effective_from: date
    created_at: datetime
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True

# --- Worker Schemas ---
class WorkerBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    phone: Optional[str] = Field(None, max_length=30)
    daily_wage: Decimal = Field(..., ge=0, le=MAX_DAILY_WAGE, description="Daily wage in rupees")

class WorkerCreate(WorkerBase):
    is_active: Optional[bool] = True
    effective_from: Optional[date] = None

class WorkerUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=120)
    phone: Optional[str] = Field(None, max_length=30)
    daily_wage: Optional[Decimal] = Field(None, ge=0, le=MAX_DAILY_WAGE)
    is_active: Optional[bool] = None

class WorkerResponse(WorkerBase):
    id: int
    is_active: bool
    created_at: datetime
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True

# --- Site Schemas ---
class SiteBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=150)
    address: Optional[str] = Field(None, max_length=255)

class SiteCreate(SiteBase):
    pass

class SiteUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=150)
    address: Optional[str] = Field(None, max_length=255)
    is_active: Optional[bool] = None

class SiteResponse(SiteBase):
    id: int
    is_active: bool
    created_at: datetime

    class Config:
        from_attributes = True

# --- Attendance Schemas (Numeric Work Units: 0, 0.5, 1, 1.5, 2) ---
ALLOWED_WORK_UNITS = {Decimal("0.0"), Decimal("0.5"), Decimal("1.0"), Decimal("1.5"), Decimal("2.0"),
                      Decimal("0"), Decimal("1"), Decimal("2")}

class AttendanceRecordCreate(BaseModel):
    worker_id: int
    site_id: Optional[int] = None
    work_units: Decimal = Field(..., description="0, 0.5, 1, 1.5, or 2")
    notes: Optional[str] = Field(None, max_length=255)

    @field_validator("work_units")
    @classmethod
    def validate_work_units(cls, v: Decimal) -> Decimal:
        v_norm = Decimal(str(v)).quantize(Decimal("0.1"))
        valid_values = {Decimal("0.0"), Decimal("0.5"), Decimal("1.0"), Decimal("1.5"), Decimal("2.0")}
        if v_norm not in valid_values:
            raise ValueError("Work units must be one of: 0, 0.5, 1, 1.5, or 2")
        return v_norm

class AttendanceBatchSaveRequest(BaseModel):
    date: date
    records: List[AttendanceRecordCreate] = Field(..., max_length=MAX_ATTENDANCE_BATCH)

class AttendanceResponse(BaseModel):
    id: int
    worker_id: int
    site_id: Optional[int]
    date: date
    work_units: Decimal
    notes: Optional[str]
    created_at: datetime

    class Config:
        from_attributes = True

class DailyAttendanceRow(BaseModel):
    worker_id: int
    worker_name: str
    daily_wage: Decimal
    phone: Optional[str] = None
    is_active: bool = True
    site_id: Optional[int] = None
    site_name: Optional[str] = None
    work_units: Optional[Decimal] = None
    notes: Optional[str] = None

class DailyAttendanceResponse(BaseModel):
    date: date
    total_workers: int
    marked_count: int
    unmarked_count: int
    total_work_units: Decimal
    workers: List[DailyAttendanceRow]

# --- Advance Schemas ---
class AdvanceCreate(BaseModel):
    worker_id: int
    amount: Decimal = Field(..., gt=0, le=MAX_ADVANCE_AMOUNT, description="Amount in rupees")
    date: date
    note: Optional[str] = Field(None, max_length=255)

class AdvanceResponse(BaseModel):
    id: int
    worker_id: int
    worker_name: Optional[str] = None
    amount: Decimal
    date: date
    note: Optional[str]
    created_at: datetime

    class Config:
        from_attributes = True

# --- Worker Detail Schemas ---
class WorkerAttendanceHistoryItem(BaseModel):
    id: int
    date: date
    work_units: Decimal
    daily_wage: Optional[Decimal] = None
    site_id: Optional[int]
    site_name: Optional[str]
    wage_earned: Decimal

class WorkerDetailResponse(BaseModel):
    worker: WorkerResponse
    current_month: str
    month_total_work_units: Decimal
    month_gross_earnings: Decimal
    month_total_advances: Decimal
    month_net_payable: Decimal
    all_time_total_advances: Decimal
    recent_attendance: List[WorkerAttendanceHistoryItem]
    recent_advances: List[AdvanceResponse]
    unique_sites_worked: List[str]

# --- Monthly Worker Record Schemas ---
class MonthlyWorkerInfo(BaseModel):
    id: int
    name: str
    daily_wage: Decimal
    is_active: bool

    class Config:
        from_attributes = True

class MonthlyWorkerMonthInfo(BaseModel):
    year: int
    month: int

class MonthlyWorkerSummary(BaseModel):
    total_units: Decimal
    gross_earnings: Decimal
    total_advances: Decimal
    net_payable: Decimal

class MonthlyWorkerAttendanceItem(BaseModel):
    date: date
    site_id: Optional[int] = None
    site_name: Optional[str] = None
    work_units: Decimal
    daily_wage: Optional[Decimal] = None
    earnings: Decimal

class MonthlyWorkerAdvanceItem(BaseModel):
    id: int
    date: date
    amount: Decimal
    note: Optional[str] = None

class MonthlyWorkerRecordResponse(BaseModel):
    worker: MonthlyWorkerInfo
    month: MonthlyWorkerMonthInfo
    summary: MonthlyWorkerSummary
    wage_breakdown: List[WageRateBreakdown] = Field(default_factory=list)
    attendance: List[MonthlyWorkerAttendanceItem]
    advances: List[MonthlyWorkerAdvanceItem]

# --- Payroll Schemas ---
class WorkerPayrollRow(BaseModel):
    worker_id: int
    worker_name: str
    phone: Optional[str]
    daily_wage: Decimal
    total_work_units: Decimal
    gross_earnings: Decimal
    total_advances: Decimal
    net_payable: Decimal
    wage_breakdown: List[WageRateBreakdown] = Field(default_factory=list)

class MonthlyPayrollResponse(BaseModel):
    year: int
    month: int
    month_name: str
    total_gross_wages: Decimal
    total_advances: Decimal
    total_net_payable: Decimal
    total_work_units: Decimal
    worker_count: int
    rows: List[WorkerPayrollRow]

# --- Dashboard Schemas ---
class DashboardMetricsResponse(BaseModel):
    current_month_material_expenses: Decimal = Decimal('0')
    current_vendor_outstanding: Decimal = Decimal('0')
    today: date
    active_workers: int
    active_sites: int
    today_marked_workers: int
    today_unmarked_workers: int
    today_total_work_units: Decimal
    month_name: str
    current_month_gross: Decimal
    current_month_advances: Decimal
    current_month_net: Decimal

class SiteSummaryItem(BaseModel):
    material_expenses: Decimal = Decimal('0')
    material_payments: Decimal = Decimal('0')
    current_vendor_dues: Decimal = Decimal('0')
    combined_expenses: Decimal = Decimal('0')
    material_categories: list[dict] = Field(default_factory=list)
    material_vendors: list[dict] = Field(default_factory=list)
    outstanding_vendors: list[dict] = Field(default_factory=list)
    site_id: int
    site_name: str
    address: Optional[str] = None
    is_active: bool
    unique_worker_count: int
    total_work_units: Decimal
    total_labour_expense: Decimal

class DashboardSiteSummary(BaseModel):
    total_sites_used: int
    total_unique_workers: int
    total_work_units: Decimal
    total_labour_expense: Decimal
    sites: List[SiteSummaryItem]

class DashboardOverviewResponse(DashboardMetricsResponse):
    site_summary: DashboardSiteSummary

# --- Site Analytics Schemas ---
class SiteDateWorkDetail(BaseModel):
    date: date
    work_units: Decimal
    daily_wage: Optional[Decimal] = None
    wage_earned: Decimal

class SiteWorkerDetail(BaseModel):
    worker_id: int
    worker_name: str
    daily_wage: Decimal
    work_units: Decimal
    labour_expense: Decimal
    wage_breakdown: List[WageRateBreakdown] = Field(default_factory=list)
    dates_worked: List[SiteDateWorkDetail]

class SiteAnalyticsItem(BaseModel):
    material_expenses: Decimal = Decimal('0')
    material_payments: Decimal = Decimal('0')
    current_vendor_dues: Decimal = Decimal('0')
    combined_expenses: Decimal = Decimal('0')
    material_categories: list[dict] = Field(default_factory=list)
    material_vendors: list[dict] = Field(default_factory=list)
    outstanding_vendors: list[dict] = Field(default_factory=list)
    site_id: int
    site_name: str
    address: Optional[str] = None
    is_active: bool
    unique_worker_count: int
    total_work_units: Decimal
    total_labour_expense: Decimal
    workers: List[SiteWorkerDetail]

class MonthlySiteAnalyticsResponse(BaseModel):
    material_expenses: Decimal = Decimal('0')
    material_payments: Decimal = Decimal('0')
    current_vendor_dues: Decimal = Decimal('0')
    combined_expenses: Decimal = Decimal('0')
    unassigned_labour_expense: Decimal = Decimal('0')
    scope: str = 'month'
    period_start: Optional[date] = None
    period_end: Optional[date] = None
    year: int
    month: int
    month_name: str
    total_sites_used: int
    total_unique_workers: int
    total_work_units: Decimal
    total_labour_expense: Decimal
    sites: List[SiteAnalyticsItem]
