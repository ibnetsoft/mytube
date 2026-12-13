"""Prepare one reproducible Python/browser runtime for the integrated Flow worker."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[1]


def main():
    runtime=ROOT/'.runtime/flow';runtime.mkdir(parents=True,exist_ok=True)
    python=runtime/('Scripts/python.exe' if os.name=='nt' else 'bin/python')
    requirements=ROOT/'requirements-flow-runtime.txt'
    sha=hashlib.sha256(requirements.read_bytes()+(ROOT/'requirements-scene-repair.txt').read_bytes()).hexdigest()
    env={**os.environ,'PLAYWRIGHT_BROWSERS_PATH':str(runtime/'browsers')}
    if not python.is_file():subprocess.run([sys.executable,'-m','venv',str(runtime)],check=True,timeout=120)
    with (runtime/'install.log').open('w',encoding='utf-8') as log:
        subprocess.run([str(python),'-m','pip','install','--disable-pip-version-check','-r',str(requirements)],check=True,stdout=log,stderr=subprocess.STDOUT,timeout=300)
        subprocess.run([str(python),'-m','playwright','install','chromium'],check=True,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=300)
    probe="import json,sys;from importlib.metadata import version;from playwright.sync_api import sync_playwright;\nwith sync_playwright() as p: print(json.dumps({'python':sys.executable,'playwright_version':version('playwright'),'browser_executable':p.chromium.executable_path}))"
    result=json.loads(subprocess.run([str(python),'-X','utf8','-c',probe],check=True,env=env,capture_output=True,text=True,timeout=30).stdout)
    if not Path(result['browser_executable']).is_file():raise ValueError('Installed browser executable missing')
    result.update(requirements_sha256=sha,browsers_path=env['PLAYWRIGHT_BROWSERS_PATH'])
    (runtime/'runtime.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
    print(json.dumps(result))


if __name__=='__main__':main()
