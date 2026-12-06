"""
[AIR-0227E-P2] Onedir variant of AIRWorker.spec, for comparison against the
onefile build (P1) and as the basis for the Inno Setup installer (P2-6).
Onedir avoids onefile's self-extraction-to-temp-dir step on every launch,
which P1's testing showed has variable (15-60s+ observed under load) cold
start latency - onedir should start close to instantly since nothing needs
extracting. Same Analysis inputs as AIRWorker.spec; only the EXE/COLLECT
tail differs (exclude_binaries=True + COLLECT, matching AIRStudio.spec's
onedir pattern) instead of onefile's single EXE.
"""
import os

from PyInstaller.utils.hooks import (
    collect_all,
    collect_submodules,
    copy_metadata,
    collect_data_files,
)

block_cipher = None
root = os.path.abspath(os.path.join(SPECPATH, "..", ".."))
worker_dir = os.path.join(root, "worker")

datas = []
binaries = []
# Existing face-preparation roles import genre contracts relative to frozen
# worker/*.py under _internal. Keep the web's exact JSONs in that coordinate.
_web_contract_dir = os.path.join(root, "auth-web", "lib")
if os.path.isdir(_web_contract_dir):
    for _name in os.listdir(_web_contract_dir):
        if _name.endswith(".json"):
            datas.append((os.path.join(_web_contract_dir, _name), "auth-web/lib"))
try:
    datas += copy_metadata("google-genai")
except Exception:
    pass

for _pkg in ("imageio", "imageio-ffmpeg", "moviepy"):
    try:
        datas += copy_metadata(_pkg)
    except Exception:
        pass

# [AIR-0227E-P2-VALIDATION §4] ffprobe.exe - matched build/version to the
# bundled ffmpeg.exe (both gyan.dev "essentials" 7.1, see
# docs/AIR_WORKER_FFMPEG_LICENSE.md). Fetched by _dev/fetch_ffprobe.py into
# a gitignored vendor cache, never committed. Placed at the top level of
# the onedir tree (sibling to AIRWorker.exe), not inside _internal/, so an
# operator can find and run it directly for diagnostics.
_ffprobe_path = os.path.join(root, "_dev", "vendor", "ffprobe", "ffprobe.exe")
if os.path.exists(_ffprobe_path):
    binaries.append((_ffprobe_path, "."))
else:
    print(f"WARNING: ffprobe.exe not found at {_ffprobe_path} - run `python _dev/fetch_ffprobe.py` first. Building WITHOUT ffprobe bundled.")

# Always use the verified full GPL; a vendor cache's short -L notice is not it.
import sys
if root not in sys.path: sys.path.insert(0, root)
from scripts.air_worker_license_inputs import ffmpeg_license_data
datas.append(ffmpeg_license_data(root))

# [AIR-0227E-P2-VALIDATION §5] THIRD_PARTY_NOTICES - copy the tracked .md
# source to a .txt name at build time (single source of truth, no drifting
# duplicate file to maintain) since the installer wants a plain .txt name.
# Written under build/ (gitignored, never a tracked source file) rather
# than packaging/windows/ itself.
_notices_src = os.path.join(SPECPATH, "THIRD_PARTY_NOTICES.md")
if os.path.exists(_notices_src):
    _notices_build_dir = os.path.join(root, "build", "_generated")
    os.makedirs(_notices_build_dir, exist_ok=True)
    _notices_txt = os.path.join(_notices_build_dir, "THIRD_PARTY_NOTICES.txt")
    with open(_notices_src, "r", encoding="utf-8") as _f:
        _notices_content = _f.read()
    with open(_notices_txt, "w", encoding="utf-8") as _f:
        _f.write(_notices_content)
    datas.append((_notices_txt, "licenses"))

pykakasi_datas, pykakasi_binaries, pykakasi_hiddenimports = collect_all("pykakasi")
datas += pykakasi_datas
binaries += pykakasi_binaries
datas += collect_data_files("pykakasi")
try:
    datas += copy_metadata("pykakasi")
except Exception:
    pass

for src, dest in [
    ("templates", "templates"),
    ("static", "static"),
    ("auth-web/public/fonts", "auth-web/public/fonts"),
    ("assets", "assets"),
]:
    path = os.path.join(root, src)
    if os.path.exists(path):
        datas.append((path, dest))

hiddenimports = [
    "isolated_connection",
    "air_motion_transport",
    "pykakasi",
    "fastapi",
    "uvicorn.logging",
    "uvicorn.loops",
    "uvicorn.loops.auto",
    "uvicorn.protocols",
    "uvicorn.protocols.http",
    "uvicorn.protocols.http.auto",
    "uvicorn.protocols.websockets",
    "uvicorn.protocols.websockets.auto",
    "uvicorn.lifespan.on",
    "pydub",
    "requests",
    "urllib3",
    "remote_drive_worker",
    "remote_drive_worker_process",
    "comfy_scene_video_worker",
    "codex_content_runner",
    "codex_character_assets",
    "worker.cowork_narration",
    "worker.voice_studio_runner",
    "worker.voice_studio_library",
    "worker.voice_studio_dashboard",
    "worker.voice_studio_ui",
    "services.voice_studio",
    "google.auth.transport.requests",
    "googleapiclient.discovery",
    "googleapiclient.http",
    "google_auth_oauthlib.flow",
    "google.oauth2.credentials",
    "win32crypt",
    "win32api",
    "pywinauto",
    "pywinauto.application",
    "pywinauto.controls.uiawrapper",
    "comtypes",
    "pywintypes",
    "win32timezone",
    # pystray — 시스템 트레이 (worker/tray_app.py)
    "pystray",
    "pystray._win32",
    # win10toast — Windows 네이티브 알림 (worker/tray_notification.py)
    "win10toast",
    "win10toast.toasticons",
]
hiddenimports += pykakasi_hiddenimports
hiddenimports += collect_submodules("pykakasi")
hiddenimports += collect_submodules("app")
hiddenimports += collect_submodules("services")
hiddenimports += collect_submodules("moviepy")
hiddenimports += collect_submodules("PIL")
hiddenimports += collect_submodules("psd_tools")

a = Analysis(
    [os.path.join(worker_dir, "air_worker_entry.py")],
    pathex=[root, worker_dir],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[os.path.join(SPECPATH, 'isolated_runtime_hook.py' if os.getenv('AIR_WORKER_ISOLATED_BUILD') == '1' else 'ordinary_runtime_hook.py')],
    excludes=[
        "auth-web",
        "saas-frontend",
        "tests",
    ],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)
from scripts.air_motion_secret_guard import assert_safe_pyinstaller_inputs
assert_safe_pyinstaller_inputs(a.scripts, a.pure, a.datas, a.binaries)
pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="AIRWorker",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=True,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    version=os.path.join(SPECPATH, "version_info.txt"),
)

coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name="AIRWorker",
)
