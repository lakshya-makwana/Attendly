"""Synthetic browser-test server. Invoke ONLY through scripts/materials_local.py."""
import os
from scripts.materials_local import require_isolated_materials_environment
require_isolated_materials_environment()
if not os.environ.get('DATABASE_URL','').startswith('postgresql://attendly_local@127.0.0.1:55439/attendly_materials_'):
    raise SystemExit('Use the identity-verifying Materials local launcher')
from tests.test_db_guard import enforce_test_database
enforce_test_database()
import uvicorn
from app.main import app


@app.middleware('http')
async def isolated_marker(request,call_next):
    response=await call_next(request)
    response.headers['X-Attendly-Isolated-Local']='55439'
    return response


uvicorn.run(app,host='127.0.0.1',port=8001)
