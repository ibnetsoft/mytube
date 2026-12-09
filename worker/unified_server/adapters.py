"""Runtime discovery and existing engine entry points, not replacement engines."""
import os
import shutil
from pathlib import Path


def availability(workspace):
    codex=bool(shutil.which('codex') or shutil.which('codex.cmd'))
    adobe=Path(os.getenv('ProgramFiles','C:/Program Files'))/'Adobe'
    ae=any(adobe.glob('Adobe After Effects */Support Files/aerender.exe')) if adobe.exists() else False
    try:
        from worker.air_motion_native import enabled,runtime_errors
        motion=enabled();errors=runtime_errors() if motion else ['existing AIR Motion deployment gate is off']
    except (ImportError,OSError):motion=False;errors=['native runtime is not configured']
    return {'script':{'installed':codex,'entry':'worker.codex_chat_production','authentication':'checked at execution'},
        'ae':{'installed':ae,'entry':'worker.local_media_supervisor','exclusive':True},
        'air_motion':{'installed':motion and not errors,'entry':'worker.render_worker:render_air_motion',
            'needs':errors,'engine_gate_preserved':True}}
