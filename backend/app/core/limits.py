"""
Input bounds and demo-account limits.

Input bounds apply to every account and turn absurd values (typos such as an extra zero, or deliberate
abuse) into clear 422 validation errors instead of database errors. They are far above real use.

Demo limits apply only to the shared, anonymous demo account, which anyone on the internet can open.
They cap how much data the demo can accumulate in the production database and how fast it can be
changed, without affecting the admin account in any way.
"""
from decimal import Decimal

# --- Input bounds (all accounts) ---
MAX_DAILY_WAGE = Decimal("100000")        # ₹1,00,000 per day
MAX_ADVANCE_AMOUNT = Decimal("1000000")   # ₹10,00,000 per advance
MAX_ATTENDANCE_BATCH = 500                # records in one attendance save

# --- Demo account limits ---
DEMO_MAX_WORKERS = 30
DEMO_MAX_SITES = 15
DEMO_MAX_ADVANCES = 300
DEMO_MAX_ATTENDANCE_RECORDS = 3000
DEMO_MAX_WAGE_RECORDS_PER_WORKER = 24

# Changes per client per minute on the demo account, and demo logins per client per minute. Counted per
# server instance (best effort: serverless instances do not share memory; the quotas above are the hard cap).
DEMO_WRITES_PER_MINUTE = 60
DEMO_LOGINS_PER_MINUTE = 20
