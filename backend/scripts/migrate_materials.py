"""Explicit, additive migration runner. No dotenv loading; no implicit application startup.

DATABASE_URL must be supplied explicitly. Remote operation additionally requires a future,
separate production approval and the --production-approved flag. Never run during development.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import make_url

NEW_TABLES = {'material_categories', 'vendors', 'material_purchases', 'material_purchase_items',
              'vendor_opening_balances', 'vendor_payments', 'vendor_payment_allocations', 'material_requests'}


def fingerprints(conn):
    result = {}
    for table in sorted(set(inspect(conn).get_table_names()) - NEW_TABLES):
        # Quote identifiers through the dialect; only catalog-supplied names are used.
        quoted = conn.dialect.identifier_preparer.quote(table)
        digest, count = hashlib.sha256(), 0
        for row in conn.execute(text(f'SELECT row_to_json(t)::text FROM {quoted} t ORDER BY id')):
            digest.update(row[0].encode())
            digest.update(b'\n')
            count += 1
        result[table] = dict(rows=count, sha256=digest.hexdigest())
    return result


def verify(conn):
    inspector = inspect(conn)
    missing = NEW_TABLES - set(inspector.get_table_names())
    if missing:
        raise RuntimeError(f'Missing Materials tables: {sorted(missing)}')
    for table in NEW_TABLES:
        columns = {c['name'] for c in inspector.get_columns(table)}
        if not {'id', 'account_id', 'created_at', 'updated_at'} <= columns:
            raise RuntimeError(f'Missing ownership/timestamps in {table}')
    fks = inspector.get_foreign_keys('vendor_payment_allocations')
    if len(fks) != 5:
        raise RuntimeError('Allocation ownership/target foreign-key verification failed')
    print('Verified all eight Materials tables and enforceable allocation references.')


def apply(conn):
    before = fingerprints(conn)
    conn.exec_driver_sql(Path(__file__).with_name('migrate_materials.sql').read_text())
    verify(conn)
    after = fingerprints(conn)
    if before != after:
        raise RuntimeError('Existing business records changed; rolling back migration')
    return dict(before=before, after=after, preserved=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--confirm-host', required=True)
    parser.add_argument('--confirm-database', required=True)
    parser.add_argument('--verify-only', action='store_true')
    parser.add_argument('--production-approved', action='store_true')
    parser.add_argument('--report', help='Write counts and hashes only (no record contents)')
    args = parser.parse_args()
    url = make_url(os.environ.get('DATABASE_URL', ''))
    if url.drivername != 'postgresql' or url.host != args.confirm_host or url.database != args.confirm_database or url.query:
        raise SystemExit('Refusing ambiguous or unconfirmed database target')
    if any(os.environ.get(k) for k in os.environ if k.startswith('PG')):
        raise SystemExit('Unset all PG* variables to prevent libpq target overrides')
    if url.host not in {'127.0.0.1', 'localhost', '::1'} and not args.production_approved:
        raise SystemExit('Remote database operation requires separate production approval')
    engine = create_engine(url)
    try:
        with engine.begin() as conn:
            if args.verify_only:
                verify(conn)
                report = {'verified': True}
            else:
                report = apply(conn)
        if args.report:
            Path(args.report).write_text(json.dumps(report, indent=2))
        print('Migration verification complete; existing records preserved.')
    finally:
        engine.dispose()


if __name__ == '__main__':
    main()
