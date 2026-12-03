"""Run every existing backend suite in its own new identity-verified local database."""
import json
import subprocess
import sys
from pathlib import Path
from uuid import uuid4

root=Path(__file__).resolve().parents[1]
results=[]
for path in sorted((root/'tests').glob('test_*.py')):
    if path.stem=='test_db_guard' or path.stem.startswith('test_materials_'):
        continue
    database='attendly_materials_reg_'+uuid4().hex[:12]
    log=Path('/private/tmp')/f'attendly_{path.stem}.log'
    with log.open('w') as output:
        result=subprocess.run([sys.executable,str(root/'scripts/materials_local.py'),'--database',database,
            'tests.'+path.stem],stdout=output,stderr=subprocess.STDOUT,cwd=root)
    entry=dict(suite=path.stem,exit_code=result.returncode,log=str(log),database=database)
    results.append(entry)
    print(json.dumps(entry),flush=True)
Path('/private/tmp/attendly-materials-regressions.json').write_text(json.dumps(results,indent=2))
raise SystemExit(int(any(r['exit_code'] for r in results)))
