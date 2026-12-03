"""Explicit, additive migration runner. No dotenv loading; no implicit application startup.

DATABASE_URL must be supplied explicitly. Remote operation additionally requires a future,
separate production approval and the --production-approved flag. Never run during development.
"""
import argparse
import hashlib
import json
import os
import urllib.parse
from pathlib import Path
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import make_url

NEW_TABLES = frozenset({
    'material_categories', 'vendors', 'material_purchases', 'material_purchase_items',
    'vendor_opening_balances', 'vendor_payments', 'vendor_payment_allocations', 'material_requests',
})

LOCAL_HOSTS = frozenset({'127.0.0.1', 'localhost', '::1'})
ALLOWED_SSL_MODES = frozenset({'require', 'verify-ca', 'verify-full'})
ALLOWED_CHANNEL_BINDINGS = frozenset({'require', 'prefer'})
ALLOWED_QUERY_PARAMS = {
    'sslmode': ALLOWED_SSL_MODES,
    'channel_binding': ALLOWED_CHANNEL_BINDINGS,
}

EXPECTED_TABLE_COLUMNS = {
    'material_categories': {'id', 'account_id', 'name', 'is_active', 'default_code', 'created_at', 'updated_at'},
    'material_requests': {'id', 'account_id', 'key', 'digest', 'resource_id', 'operation', 'created_at', 'updated_at'},
    'vendors': {'id', 'account_id', 'name', 'phone', 'address', 'gstin', 'notes', 'is_active', 'created_at', 'updated_at'},
    'material_purchases': {
        'id', 'account_id', 'vendor_id', 'site_id', 'date', 'invoice', 'notes',
        'subtotal', 'transport', 'other', 'discount', 'total', 'cancelled_on',
        'correction_reason', 'replaces_id', 'created_at', 'updated_at',
    },
    'vendor_opening_balances': {
        'id', 'account_id', 'vendor_id', 'site_id', 'date', 'total', 'notes',
        'cancelled_on', 'correction_reason', 'replaces_id', 'created_at', 'updated_at',
    },
    'vendor_payments': {
        'id', 'account_id', 'vendor_id', 'date', 'total', 'method', 'reference',
        'notes', 'reversed_on', 'correction_reason', 'created_at', 'updated_at',
    },
    'material_purchase_items': {
        'id', 'account_id', 'purchase_id', 'category_id', 'category_name',
        'quantity', 'unit', 'rate', 'cost', 'created_at', 'updated_at',
    },
    'vendor_payment_allocations': {
        'id', 'account_id', 'vendor_id', 'site_id', 'payment_id',
        'purchase_id', 'opening_id', 'amount', 'created_at', 'updated_at',
    },
}

EXPECTED_INDEXES = {
    'material_categories': {'uq_material_category_name', 'ix_material_categories_account_id'},
    'material_requests': {'ix_material_requests_account_id'},
    'vendors': {'ix_vendors_account_id'},
    'material_purchases': {'ix_material_purchase_lookup', 'ix_material_purchase_period', 'ix_material_purchases_account_id'},
    'vendor_opening_balances': {'ix_vendor_opening_lookup', 'uq_vendor_opening_active', 'ix_vendor_opening_balances_account_id'},
    'vendor_payments': {'ix_vendor_payments_account_id', 'ix_vendor_payment_lookup'},
    'material_purchase_items': {'ix_material_purchase_items_account_id', 'ix_material_purchase_items_purchase_id'},
    'vendor_payment_allocations': {
        'ix_vendor_payment_allocations_account_id',
        'ix_vendor_payment_allocations_opening_id',
        'ix_vendor_payment_allocations_purchase_id',
        'ix_vendor_payment_allocations_payment_id',
    },
}

MIN_FK_COUNTS = {
    'material_categories': 1,
    'material_requests': 1,
    'vendors': 1,
    'material_purchases': 4,
    'vendor_opening_balances': 4,
    'vendor_payments': 2,
    'material_purchase_items': 3,
    'vendor_payment_allocations': 5,
}

MIN_CHECK_COUNTS = {
    'material_purchases': 2,
    'vendor_opening_balances': 2,
    'vendor_payments': 3,
    'material_purchase_items': 1,
    'vendor_payment_allocations': 1,
}


def validate_migration_url(
    raw_url: str,
    confirm_host: str,
    confirm_database: str,
    production_approved: bool = False,
    environ: dict | None = None,
):
    """Validate and normalize a PostgreSQL URL for migration without exposing credentials."""
    env = os.environ if environ is None else environ
    if any(env.get(k) for k in env if k.startswith('PG')):
        raise SystemExit('Unset all PG* variables to prevent libpq target overrides')

    url_text = (raw_url or '').strip()
    if not url_text:
        raise SystemExit('DATABASE_URL must be supplied explicitly')

    # Inspect raw URL query parameters before SQLAlchemy normalization to reject duplicates/blank values.
    try:
        split = urllib.parse.urlsplit(url_text)
        raw_pairs = urllib.parse.parse_qsl(split.query, keep_blank_values=True)
    except ValueError as exc:
        raise SystemExit('Malformed DATABASE_URL') from exc

    query_params: dict[str, str] = {}
    for raw_key, raw_val in raw_pairs:
        key = raw_key.lower()
        if key in query_params:
            raise SystemExit(f'Refusing duplicate connection query parameter: {raw_key}')
        if not raw_val:
            raise SystemExit(f'Refusing empty query parameter value: {raw_key}')
        allowed_values = ALLOWED_QUERY_PARAMS.get(key)
        if not allowed_values:
            raise SystemExit(f'Refusing unsupported connection query parameter: {raw_key}')
        if raw_val not in allowed_values:
            raise SystemExit(f'Refusing disallowed value for connection parameter {key}')
        query_params[key] = raw_val

    normalized_text = (
        url_text.replace('postgres://', 'postgresql://', 1)
        if url_text.startswith('postgres://')
        else url_text
    )
    try:
        url = make_url(normalized_text)
    except Exception as exc:
        raise SystemExit('Malformed DATABASE_URL') from exc

    if url.drivername != 'postgresql':
        raise SystemExit('Refusing non-PostgreSQL database driver')

    host = (url.host or '').strip().lower()
    expected_host = (confirm_host or '').strip().lower()
    database = (url.database or '').strip()
    expected_database = (confirm_database or '').strip()
    if (
        not host
        or not database
        or ',' in host
        or ',' in expected_host
        or host != expected_host
        or database != expected_database
    ):
        raise SystemExit('Refusing ambiguous or unconfirmed database target')

    # Double-check parsed SQLAlchemy query keys as well.
    for key, val in url.query.items():
        key_l = key.lower()
        if isinstance(val, tuple) or key_l not in ALLOWED_QUERY_PARAMS or val not in ALLOWED_QUERY_PARAMS[key_l]:
            raise SystemExit(f'Refusing unsupported connection query parameter: {key}')

    is_local = host in LOCAL_HOSTS
    if not is_local:
        if not production_approved:
            raise SystemExit('Remote database operation requires separate production approval')
        if query_params.get('sslmode') not in ALLOWED_SSL_MODES:
            raise SystemExit('Remote database connection must explicitly enforce sslmode=require, verify-ca, or verify-full')

    return url, {
        'host': host,
        'port': url.port or 5432,
        'database': database,
        'sslmode': query_params.get('sslmode', 'local-default' if is_local else ''),
        'channel_binding': query_params.get('channel_binding'),
    }


def verify_database_identity(conn, expected_database: str) -> dict:
    """Confirm connected database identity inside the active session without printing secrets."""
    row = conn.execute(text(
        'SELECT current_database(), current_schema(), current_user, '
        'inet_server_addr()::text, version()'
    )).one()
    db_name, schema_name, db_user, server_addr, server_version = row
    if db_name != expected_database:
        raise RuntimeError(f'Connected database mismatch: expected {expected_database}, got {db_name}')
    if schema_name != 'public':
        raise RuntimeError(f'Unexpected schema: expected public, got {schema_name}')
    return {
        'database': db_name,
        'schema': schema_name,
        'user': db_user,
        'server_addr': server_addr or 'local',
        'version': server_version,
    }


def _deterministic_order_clause(inspector, conn, table: str) -> str:
    pk_cols = (inspector.get_pk_constraint(table) or {}).get('constrained_columns') or []
    if pk_cols:
        return ', '.join(conn.dialect.identifier_preparer.quote(c) for c in pk_cols)
    cols = {c['name'] for c in inspector.get_columns(table)}
    if 'id' in cols:
        return conn.dialect.identifier_preparer.quote('id')
    quoted = conn.dialect.identifier_preparer.quote(table)
    return f'to_jsonb({quoted})::text'


def fingerprints(conn) -> dict:
    """Compute deterministic row counts and full-table SHA-256 digests across existing tables."""
    inspector = inspect(conn)
    result = {}
    for table in sorted(set(inspector.get_table_names()) - set(NEW_TABLES)):
        # Quote identifiers through the dialect; only catalog-supplied names are used.
        quoted = conn.dialect.identifier_preparer.quote(table)
        order_clause = _deterministic_order_clause(inspector, conn, table)
        digest, count = hashlib.sha256(), 0
        sql = f'SELECT to_jsonb(t)::text FROM {quoted} t ORDER BY {order_clause}'
        for row in conn.execute(text(sql)):
            digest.update(row[0].encode('utf-8'))
            digest.update(b'\n')
            count += 1
        result[table] = {'rows': count, 'sha256': digest.hexdigest()}
    return result


def verify(conn) -> dict:
    """Verify all eight Materials tables, columns, indexes, foreign keys, and check constraints."""
    inspector = inspect(conn)
    present_tables = set(inspector.get_table_names())
    missing = set(NEW_TABLES) - present_tables
    if missing:
        raise RuntimeError(f'Missing Materials tables: {sorted(missing)}')

    summary = {}
    for table in sorted(NEW_TABLES):
        columns = {c['name'] for c in inspector.get_columns(table)}
        required_cols = EXPECTED_TABLE_COLUMNS[table]
        missing_cols = required_cols - columns
        if missing_cols:
            raise RuntimeError(f'Missing columns in {table}: {sorted(missing_cols)}')

        indexes = {idx['name'] for idx in inspector.get_indexes(table)}
        missing_idx = EXPECTED_INDEXES[table] - indexes
        if missing_idx:
            raise RuntimeError(f'Missing indexes in {table}: {sorted(missing_idx)}')

        fks = inspector.get_foreign_keys(table)
        if len(fks) < MIN_FK_COUNTS[table]:
            raise RuntimeError(f'Foreign-key verification failed in {table}: expected >= {MIN_FK_COUNTS[table]}, got {len(fks)}')

        check_count = conn.execute(text(
            "SELECT count(*) FROM pg_constraint c "
            "JOIN pg_class r ON r.oid = c.conrelid "
            "JOIN pg_namespace n ON n.oid = r.relnamespace "
            "WHERE n.nspname = current_schema() AND r.relname = :table AND c.contype = 'c'"
        ), {'table': table}).scalar() or 0
        min_checks = MIN_CHECK_COUNTS.get(table, 0)
        if check_count < min_checks:
            raise RuntimeError(f'Check-constraint verification failed in {table}: expected >= {min_checks}, got {check_count}')

        summary[table] = {
            'columns': len(columns),
            'indexes': len(indexes),
            'foreign_keys': len(fks),
            'check_constraints': int(check_count),
        }

    print('Verified all eight Materials tables, indexes, foreign keys, and check constraints.')
    return summary


def apply(conn) -> dict:
    """Execute additive DDL inside caller's transaction and confirm existing data is unchanged."""
    before = fingerprints(conn)
    conn.exec_driver_sql(Path(__file__).with_name('migrate_materials.sql').read_text())
    schema_summary = verify(conn)
    after = fingerprints(conn)
    if before != after:
        changed = sorted(t for t in set(before) | set(after) if before.get(t) != after.get(t))
        raise RuntimeError(f'Existing business records changed in {changed}; rolling back migration')
    return {
        'before': before,
        'after': after,
        'preserved': True,
        'schema_summary': schema_summary,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--confirm-host', required=True)
    parser.add_argument('--confirm-database', required=True)
    parser.add_argument('--verify-only', action='store_true')
    parser.add_argument('--production-approved', action='store_true')
    parser.add_argument('--report', help='Write counts and hashes only (no record contents)')
    args = parser.parse_args()

    url, target = validate_migration_url(
        os.environ.get('DATABASE_URL', ''),
        confirm_host=args.confirm_host,
        confirm_database=args.confirm_database,
        production_approved=args.production_approved,
    )
    print(
        f"Validated target: {target['host']}:{target['port']}/{target['database']} "
        f"(sslmode={target['sslmode']})"
    )

    engine = create_engine(url)
    try:
        # REPEATABLE READ establishes one consistent snapshot for pre/post fingerprinting
        # so concurrent legitimate app writes do not cause false mismatches while internal
        # mutations to existing rows are caught before commit.
        with engine.connect().execution_options(isolation_level='REPEATABLE READ') as conn:
            with conn.begin():
                identity = verify_database_identity(conn, target['database'])
                print(
                    f"Verified database identity: db={identity['database']} schema={identity['schema']} "
                    f"user={identity['user']} server={identity['server_addr']}"
                )
                if args.verify_only:
                    schema_summary = verify(conn)
                    report = {
                        'verified': True,
                        'identity': {'database': identity['database'], 'schema': identity['schema']},
                        'fingerprints': fingerprints(conn),
                        'schema_summary': schema_summary,
                    }
                else:
                    report = apply(conn)
                    report['identity'] = {'database': identity['database'], 'schema': identity['schema']}
        if args.report:
            Path(args.report).write_text(json.dumps(report, indent=2))
        print('Migration verification complete; existing records preserved.')
    finally:
        engine.dispose()


if __name__ == '__main__':
    main()
