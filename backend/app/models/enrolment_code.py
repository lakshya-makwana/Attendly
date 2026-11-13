from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, DateTime, ForeignKey
from ..core.database import Base


class EnrolmentCode(Base):
    """
    Table of the removed one-time recovery-code feature (commit 5f6fcb4). Nothing reads or writes it any
    more; the model is kept only so the existing auth_enrolment_codes table and its data are left as they
    are and no migration is needed.
    """
    __tablename__ = "auth_enrolment_codes"

    id = Column(Integer, primary_key=True)
    account_id = Column(Integer, ForeignKey("admin_settings.id", ondelete="CASCADE"), nullable=False, index=True)
    code_hash = Column(String(64), nullable=False, unique=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    expires_at = Column(DateTime(timezone=True), nullable=False)
    used_at = Column(DateTime(timezone=True), nullable=True)
    revoked_at = Column(DateTime(timezone=True), nullable=True)
    failed_attempts = Column(Integer, nullable=False, default=0, server_default="0")
