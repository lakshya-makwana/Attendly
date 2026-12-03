"""Offline SQL generation; does not connect to a database. Review output before applying."""
from pathlib import Path
from scripts.materials_local import require_isolated_materials_environment
require_isolated_materials_environment()
from sqlalchemy import create_mock_engine
from app.core.database import Base
import app.models

NAMES = {'material_categories', 'vendors', 'material_purchases', 'material_purchase_items',
         'vendor_opening_balances', 'vendor_payments', 'vendor_payment_allocations', 'material_requests'}
statements = ["-- Additive Materials migration. Run in ONE transaction; migration runner verifies fingerprints.\n",
              "SET LOCAL lock_timeout = '5s';\nSET LOCAL statement_timeout = '60s';\n"]


def emit(sql, *args, **kwargs):
    statements.append(str(sql.compile(dialect=engine.dialect)).strip().replace('CREATE TABLE ', 'CREATE TABLE IF NOT EXISTS ').replace('CREATE INDEX ', 'CREATE INDEX IF NOT EXISTS ').replace('CREATE UNIQUE INDEX ', 'CREATE UNIQUE INDEX IF NOT EXISTS ') + ';\n')


engine = create_mock_engine('postgresql://', emit)
Base.metadata.create_all(engine, tables=[t for t in Base.metadata.sorted_tables if t.name in NAMES], checkfirst=False)
Path(__file__).with_name('migrate_materials.sql').write_text('\n'.join(line.rstrip() for line in '\n'.join(statements).splitlines()) + '\n')
print('Generated migration SQL without making a database connection.')
