"""Run a Python module using ONLY the dedicated Materials local cluster.

No dotenv or inherited database credentials are used. Verifies the server identity before
creating/selecting a dedicated database. Usage: venv/bin/python scripts/materials_local.py MODULE [ARGS]
"""
import os
import runpy
import sys
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOCAL_URL = 'postgresql://attendly_local@127.0.0.1:55439/attendly_materials_test'
CLUSTER = '/private/tmp/attendly-materials-pg-20261203'


def require_isolated_materials_environment():
    url=os.environ.get('DATABASE_URL','')
    if (os.environ.get('ATTENDLY_MATERIALS_LOCAL_VERIFIED')!=CLUSTER
            or not re.fullmatch(r'postgresql://attendly_local@127\.0\.0\.1:55439/attendly_materials_[a-z0-9_]{1,40}',url)
            or os.environ.get('TEST_DATABASE_URL')!=url
            or os.environ.get('ENVIRONMENT')!='development'
            or any(os.environ.get(k) for k in os.environ if k.startswith('PG') or k.startswith('VERCEL'))):
        raise RuntimeError('Run Materials tests only through the identity-verifying scripts/materials_local.py launcher')


def configure(database='attendly_materials_test'):
    if not re.fullmatch(r'attendly_materials_[a-z0-9_]{1,40}', database):
        raise RuntimeError('Only dedicated attendly_materials_* databases are allowed')
    local_url = 'postgresql://attendly_local@127.0.0.1:55439/' + database
    # Clear all ambient libpq and hosted-deployment switches before importing any application code.
    for key in list(os.environ):
        if key.startswith('PG') or key.startswith('VERCEL') or key in {
                'DATABASE_URL', 'TEST_DATABASE_URL', 'JWT_SECRET', 'SECRET_KEY', 'ADMIN_MPIN',
                'ALLOW_REMOTE_DATABASE', 'ENVIRONMENT', 'PRODUCTION_DATABASE_HOSTS'}:
            os.environ.pop(key, None)
    os.environ.update(DATABASE_URL=local_url, TEST_DATABASE_URL=local_url,
        JWT_SECRET='materials-isolated-local-test-secret-20261203', ADMIN_MPIN='4826',
        ENVIRONMENT='development', ALLOW_REMOTE_DATABASE='false')
    # Suppress dotenv entirely: existing environment files are neither read nor changed.
    import dotenv
    dotenv.load_dotenv = lambda *args, **kwargs: False
    import psycopg2
    conn = psycopg2.connect('postgresql://attendly_local@127.0.0.1:55439/postgres')
    try:
        conn.autocommit = True
        with conn.cursor() as cur:
            cur.execute("SELECT host(inet_server_addr()), inet_server_port(), current_user, current_setting('data_directory')")
            identity = cur.fetchone()
            if identity != ('127.0.0.1', 55439, 'attendly_local', CLUSTER):
                raise RuntimeError('Local database identity mismatch; refusing all operations')
            print('Verified dedicated local cluster: 127.0.0.1:55439; production excluded.', flush=True)
            cur.execute('SELECT 1 FROM pg_database WHERE datname = %s', (database,))
            if cur.fetchone() is None:
                from psycopg2.sql import SQL, Identifier
                cur.execute(SQL('CREATE DATABASE {} OWNER attendly_local').format(Identifier(database)))
    finally:
        conn.close()
    os.environ['ATTENDLY_MATERIALS_LOCAL_VERIFIED']=CLUSTER
    sys.path.insert(0, str(ROOT))
    os.chdir(ROOT)


if __name__ == '__main__':
    database = 'attendly_materials_test'
    if len(sys.argv)>2 and sys.argv[1]=='--database':
        database=sys.argv[2]
        del sys.argv[1:3]
    configure(database)
    if len(sys.argv) < 2:
        raise SystemExit('Supply a module to run')
    module = sys.argv[1]
    sys.argv = [module, *sys.argv[2:]]
    runpy.run_module(module, run_name='__main__', alter_sys=True)
