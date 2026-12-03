"""Materials accounting. Financial history has RESTRICT foreign keys and no delete cascades."""
from datetime import datetime, timezone
from sqlalchemy import (Column, Integer, String, Boolean, Date, DateTime, Numeric,
                        ForeignKey, ForeignKeyConstraint, CheckConstraint, UniqueConstraint, Index, func)
from ..core.database import Base

MATERIAL_TABLE_NAMES = frozenset({'material_categories', 'vendors', 'material_purchases',
    'material_purchase_items', 'vendor_opening_balances', 'vendor_payments',
    'vendor_payment_allocations', 'material_requests'})


def now():
    return datetime.now(timezone.utc)


class Owned:
    id = Column(Integer, primary_key=True)
    account_id = Column(Integer, ForeignKey("admin_settings.id", ondelete="RESTRICT"), nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=now)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=now, onupdate=now)


class MaterialCategory(Owned, Base):
    __tablename__ = "material_categories"
    name = Column(String(100), nullable=False)
    is_active = Column(Boolean, nullable=False, default=True)
    default_code = Column(String(30))
    __table_args__ = (Index("uq_material_category_name", "account_id", func.lower(func.trim(name)), unique=True),
                      UniqueConstraint("account_id", "default_code"))


class Vendor(Owned, Base):
    __tablename__ = "vendors"
    name = Column(String(150), nullable=False)
    phone = Column(String(30), nullable=False, default="")
    address = Column(String(500), nullable=False, default="")
    gstin = Column(String(15), nullable=False, default="")
    notes = Column(String(2000), nullable=False, default="")
    is_active = Column(Boolean, nullable=False, default=True)
    __table_args__ = (UniqueConstraint("account_id", "id"),)


class MaterialPurchase(Owned, Base):
    __tablename__ = "material_purchases"
    vendor_id = Column(Integer, ForeignKey("vendors.id", ondelete="RESTRICT"), nullable=False)
    site_id = Column(Integer, ForeignKey("sites.id", ondelete="RESTRICT"), nullable=False)
    date = Column(Date, nullable=False)
    invoice = Column(String(100), nullable=False, default="")
    notes = Column(String(2000), nullable=False, default="")
    subtotal = Column(Numeric(16, 2), nullable=False)
    transport = Column(Numeric(16, 2), nullable=False, default=0)
    other = Column(Numeric(16, 2), nullable=False, default=0)
    discount = Column(Numeric(16, 2), nullable=False, default=0)
    total = Column(Numeric(16, 2), nullable=False)
    cancelled_on = Column(Date)
    correction_reason = Column(String(500))
    replaces_id = Column(Integer, ForeignKey("material_purchases.id", ondelete="RESTRICT"), unique=True)
    __table_args__ = (
        UniqueConstraint("account_id", "vendor_id", "site_id", "id"),
        CheckConstraint("subtotal >= 0 AND transport >= 0 AND other >= 0 AND discount >= 0 AND total >= 0 AND total = subtotal + transport + other - discount"),
        CheckConstraint("cancelled_on IS NULL OR (cancelled_on >= date AND correction_reason IS NOT NULL)"),
        Index("ix_material_purchase_lookup", "account_id", "vendor_id", "site_id", "date", "id"),
        Index("ix_material_purchase_period", "account_id", "date"),
    )


class MaterialPurchaseItem(Owned, Base):
    __tablename__ = "material_purchase_items"
    purchase_id = Column(Integer, ForeignKey("material_purchases.id", ondelete="RESTRICT"), nullable=False, index=True)
    category_id = Column(Integer, ForeignKey("material_categories.id", ondelete="RESTRICT"), nullable=False)
    category_name = Column(String(100), nullable=False)
    quantity = Column(Numeric(14, 4), nullable=False)
    unit = Column(String(40), nullable=False)
    rate = Column(Numeric(14, 4), nullable=False)
    cost = Column(Numeric(16, 2), nullable=False)
    __table_args__ = (CheckConstraint("quantity > 0 AND rate >= 0 AND cost >= 0"),)


class VendorOpeningBalance(Owned, Base):
    __tablename__ = "vendor_opening_balances"
    vendor_id = Column(Integer, ForeignKey("vendors.id", ondelete="RESTRICT"), nullable=False)
    site_id = Column(Integer, ForeignKey("sites.id", ondelete="RESTRICT"), nullable=False)
    date = Column(Date, nullable=False)
    total = Column(Numeric(16, 2), nullable=False)
    notes = Column(String(2000), nullable=False, default="")
    cancelled_on = Column(Date)
    correction_reason = Column(String(500))
    replaces_id = Column(Integer, ForeignKey("vendor_opening_balances.id", ondelete="RESTRICT"), unique=True)
    __table_args__ = (
        UniqueConstraint("account_id", "vendor_id", "site_id", "id"),
        CheckConstraint("total > 0"),
        CheckConstraint("cancelled_on IS NULL OR (cancelled_on >= date AND correction_reason IS NOT NULL)"),
        Index("ix_vendor_opening_lookup", "account_id", "vendor_id", "site_id", "date", "id"),
        Index("uq_vendor_opening_active", "account_id", "vendor_id", "site_id", "date", unique=True,
              postgresql_where=cancelled_on.is_(None)),
    )


class VendorPayment(Owned, Base):
    __tablename__ = "vendor_payments"
    vendor_id = Column(Integer, ForeignKey("vendors.id", ondelete="RESTRICT"), nullable=False)
    date = Column(Date, nullable=False)
    total = Column(Numeric(16, 2), nullable=False)
    method = Column(String(20), nullable=False)
    reference = Column(String(100), nullable=False, default="")
    notes = Column(String(2000), nullable=False, default="")
    reversed_on = Column(Date)
    correction_reason = Column(String(500))
    __table_args__ = (
        UniqueConstraint("account_id", "vendor_id", "id"),
        CheckConstraint("total > 0"),
        CheckConstraint("method IN ('Cash','UPI','Bank transfer','Cheque','Other')"),
        CheckConstraint("reversed_on IS NULL OR (reversed_on >= date AND correction_reason IS NOT NULL)"),
        Index("ix_vendor_payment_lookup", "account_id", "vendor_id", "date", "id"),
    )


class VendorPaymentAllocation(Owned, Base):
    __tablename__ = "vendor_payment_allocations"
    vendor_id = Column(Integer, nullable=False)
    site_id = Column(Integer, ForeignKey("sites.id", ondelete="RESTRICT"), nullable=False)
    payment_id = Column(Integer, nullable=False, index=True)
    purchase_id = Column(Integer, index=True)
    opening_id = Column(Integer, index=True)
    amount = Column(Numeric(16, 2), nullable=False)
    __table_args__ = (
        CheckConstraint("amount > 0 AND ((purchase_id IS NOT NULL AND opening_id IS NULL) OR (purchase_id IS NULL AND opening_id IS NOT NULL))"),
        ForeignKeyConstraint(["account_id", "vendor_id", "payment_id"], ["vendor_payments.account_id", "vendor_payments.vendor_id", "vendor_payments.id"], ondelete="RESTRICT"),
        ForeignKeyConstraint(["account_id", "vendor_id", "site_id", "purchase_id"], ["material_purchases.account_id", "material_purchases.vendor_id", "material_purchases.site_id", "material_purchases.id"], ondelete="RESTRICT"),
        ForeignKeyConstraint(["account_id", "vendor_id", "site_id", "opening_id"], ["vendor_opening_balances.account_id", "vendor_opening_balances.vendor_id", "vendor_opening_balances.site_id", "vendor_opening_balances.id"], ondelete="RESTRICT"),
        UniqueConstraint("payment_id", "purchase_id"), UniqueConstraint("payment_id", "opening_id"),
    )


class MaterialRequest(Owned, Base):
    __tablename__ = "material_requests"
    key = Column(String(64), nullable=False)
    digest = Column(String(64), nullable=False)
    resource_id = Column(Integer, nullable=False)
    operation = Column(String(40), nullable=False)
    __table_args__ = (UniqueConstraint("account_id", "key"),)
