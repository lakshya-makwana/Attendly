from datetime import date as Date
from decimal import Decimal
from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator
from ..core.business_date import business_today

Money = Annotated[Decimal, Field(ge=0, le=Decimal('9999999999.99'), max_digits=12, decimal_places=2)]
PositiveMoney = Annotated[Decimal, Field(gt=0, le=Decimal('9999999999.99'), max_digits=12, decimal_places=2)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Method = Literal['Cash', 'UPI', 'Bank transfer', 'Cheque', 'Other']


class Input(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)


class CategoryInput(Input):
    name: Name
    is_active: bool = True


class VendorInput(Input):
    name: Annotated[str, StringConstraints(min_length=1, max_length=150)]
    phone: str = Field('', max_length=30)
    address: str = Field('', max_length=500)
    gstin: str = Field('', max_length=15)
    notes: str = Field('', max_length=2000)
    is_active: bool = True


class Dated(Input):
    date: Date = Field(default_factory=business_today)

    @field_validator('date')
    @classmethod
    def valid_date(cls, value):
        if not Date(2000, 1, 1) <= value <= business_today():
            raise ValueError('Date must be between 2000-01-01 and the current Indian business date')
        return value


class ItemInput(Input):
    category_id: int = Field(gt=0)
    quantity: Decimal = Field(gt=0, le=Decimal('99999999.9999'), max_digits=12, decimal_places=4)
    unit: Annotated[str, StringConstraints(min_length=1, max_length=40)]
    rate: Decimal = Field(ge=0, le=Decimal('99999999.9999'), max_digits=12, decimal_places=4)


class PurchaseInput(Dated):
    vendor_id: int = Field(gt=0)
    site_id: int = Field(gt=0)
    items: list[ItemInput] = Field(min_length=1, max_length=50)
    invoice: str = Field('', max_length=100)
    transport: Money = Decimal('0')
    other: Money = Decimal('0')
    discount: Money = Decimal('0')
    initial_payment: Money = Decimal('0')
    method: Method | None = None
    reference: str = Field('', max_length=100)
    notes: str = Field('', max_length=2000)


class AllocationInput(Input):
    kind: Literal['purchase', 'opening']
    id: int = Field(gt=0)
    site_id: int = Field(gt=0)
    amount: PositiveMoney


class PaymentInput(Dated):
    vendor_id: int = Field(gt=0)
    total: PositiveMoney
    method: Method
    reference: str = Field('', max_length=100)
    notes: str = Field('', max_length=2000)
    allocations: list[AllocationInput] | None = Field(None, min_length=1, max_length=200)
    site_ids: list[int] | None = Field(None, min_length=1, max_length=100)


class OpeningInput(Dated):
    vendor_id: int = Field(gt=0)
    site_id: int = Field(gt=0)
    total: PositiveMoney
    notes: str = Field('', max_length=2000)
    confirmed: Literal[True]


class InlineOpeningInput(Dated):
    site_id: int = Field(gt=0)
    total: PositiveMoney
    notes: str = Field('', max_length=2000)
    confirmed: Literal[True]


class VendorCreateInput(VendorInput):
    opening_balances: list[InlineOpeningInput] = Field(default_factory=list,max_length=50)


class CorrectionInput(Input):
    confirmed: Literal[True]
    reason: Annotated[str, StringConstraints(min_length=5, max_length=500)]


class PurchaseCorrection(CorrectionInput):
    replacement: PurchaseInput | None = None


class OpeningCorrection(CorrectionInput):
    replacement: OpeningInput | None = None
