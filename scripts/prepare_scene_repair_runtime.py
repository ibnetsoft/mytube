"""One-time, workspace-local repair runtime; never install packages per scene."""
import hashlib
import json
import os
import subprocess
import sys
import time
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
RUNTIME=ROOT/'.runtime/scene-repair'
PYTHON=RUNTIME/('Scripts/python.exe' if os.name=='nt' else 'bin/python')
PROBE="import cv2,numpy,PIL,imageio_ffmpeg,requests,google.auth,cryptography,json,sys;from importlib.metadata import version;print(json.dumps({'python':sys.executable,'versions':{n:version(n) for n in ['opencv-python','numpy','Pillow','imageio-ffmpeg','requests','google-auth','cryptography']}}))"


def main():
    started=time.monotonic();requirements=ROOT/'requirements-scene-repair.txt';sha=hashlib.sha256(requirements.read_bytes()).hexdigest()
    receipt=RUNTIME/'runtime.json'
    if receipt.is_file() and PYTHON.is_file():
        old=json.loads(receipt.read_text(encoding='utf-8'))
        if old.get('requirements_sha256')==sha:
            result=subprocess.run([str(PYTHON),'-X','utf8','-c',PROBE],check=True,capture_output=True,text=True)
            print(json.dumps({'reused':True,'runtime':json.loads(result.stdout),'elapsed_seconds':time.monotonic()-started}));return
    RUNTIME.mkdir(parents=True,exist_ok=True)
    if not PYTHON.exists():subprocess.run([sys.executable,'-m','venv',str(RUNTIME)],check=True,timeout=120)
    with (RUNTIME/'install.log').open('w',encoding='utf-8') as log:
        result=subprocess.run([str(PYTHON),'-m','pip','install','--disable-pip-version-check','-r',str(requirements)],stdout=log,stderr=subprocess.STDOUT,text=True,timeout=300)
    if result.returncode:raise SystemExit('Repair runtime installation failed; inspect .runtime/scene-repair/install.log')
    result=subprocess.run([str(PYTHON),'-X','utf8','-c',PROBE],check=True,capture_output=True,text=True,timeout=30)
    descriptor={**json.loads(result.stdout),'requirements_sha256':sha,'elapsed_seconds':time.monotonic()-started}
    receipt.write_text(json.dumps(descriptor,indent=2),encoding='utf-8');print(json.dumps(descriptor))

if __name__=='__main__':main()
