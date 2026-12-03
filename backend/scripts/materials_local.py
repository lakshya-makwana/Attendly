"""Run a Python module using ONLY the dedicated Materials local cluster.

No dotenv or inherited database credentials are used. Verifies the server identity before
creating/selecting a dedicated database. Usage: venv/bin/python scripts/materials_local.py MODULE [ARGS]
"""
import os
import runpy
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOCAL_URL = 'postgresql://attendly_local@127.0.0.1:55439/attendly_materials_test'
CLUSTER = '/private/tmp/attendly-materials-pg-20261203'


def configure():
    # Clear all ambient libpq and hosted-deployment switches before importing any application code.
    for key in list(os.environ):
        if key.startswith('PG') or key.startswith('VERCEL') or key in {
                'DATABASE_URL', 'TEST_DATABASE_URL', 'JWT_SECRET', 'SECRET_KEY', 'ADMIN_MPIN',
                'ALLOW_REMOTE_DATABASE', 'ENVIRONMENT', 'PRODUCTION_DATABASE_HOSTS'}:
            os.environ.pop(key, None)
    os.environ.update(DATABASE_URL=LOCAL_URL, TEST_DATABASE_URL=LOCAL_URL,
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
            cur.execute("SELECT 1 FROM pg_database WHERE datname = 'attendly_materials_test'")
            if cur.fetchone() is None:
                cur.execute('CREATE DATABASE attendly_materials_test OWNER attendly_local')
    finally:
        conn.close()
    sys.path.insert(0, str(ROOT))
    os.chdir(ROOT)


if __name__ == '__main__':
    configure()
    if len(sys.argv) < 2:
        raise SystemExit('Supply a module to run')
    module = sys.argv[1]
    sys.argv = [module, *sys.argv[2:]]
    runpy.run_module(module, run_name='__main__', alter_sys=True)
