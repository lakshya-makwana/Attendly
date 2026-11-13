"""
MPIN rules shared by every path that SETS an admin MPIN (change-mpin, first-time bootstrap, local seeding).

The login screen sends MPIN 1234 to the demo account, so an admin whose MPIN is 1234 could never log in
from the app. Login itself is unchanged: an existing MPIN is never rejected or altered here.
scripts/admin_recovery.py repeats the value because it deliberately does not import the application.
"""
RESERVED_DEMO_MPIN = "1234"
RESERVED_MPIN_MESSAGE = "MPIN 1234 is reserved for the demo account. Please choose a different MPIN."


def is_reserved_mpin(mpin) -> bool:
    return (mpin or "").strip() == RESERVED_DEMO_MPIN
