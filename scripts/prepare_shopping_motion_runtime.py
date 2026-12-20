"""One-time isolated landmark runtime; leaves existing worker packages intact."""
from pathlib import Path
import hashlib
import subprocess
import sys
import urllib.request

root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root))
from worker.shopping_face_landmarks import MODEL_SHA, MODEL_URL
runtime=root/'_dev/shopping-landmarks-runtime'
python=runtime/'Scripts/python.exe'
if not python.is_file():subprocess.run([sys.executable,'-m','venv','--system-site-packages',str(runtime)],check=True)
check=subprocess.run([str(python),'-c','import mediapipe; assert mediapipe.__version__=="0.10.32"'],capture_output=True)
if check.returncode:subprocess.run([str(python),'-m','pip','install','--disable-pip-version-check','mediapipe==0.10.32'],check=True,timeout=300)
model=root/'_dev/shopping-motion-runtime/face_landmarker.task'
if not model.is_file() or hashlib.sha256(model.read_bytes()).hexdigest()!=MODEL_SHA:
    with urllib.request.urlopen(MODEL_URL,timeout=60) as response:data=response.read(4_000_000)
    if hashlib.sha256(data).hexdigest()!=MODEL_SHA:raise ValueError('Official model hash mismatch')
    model.parent.mkdir(parents=True,exist_ok=True)
    temporary=model.with_suffix('.download');temporary.write_bytes(data);temporary.replace(model)
print('Isolated shopping landmark runtime and official model verified.')
