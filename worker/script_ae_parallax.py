"""Bind saved parallax directions to actual source-bound transparent planes."""
from pathlib import Path
import hashlib
from PIL import Image

CONTRACT='script_ae_parallax/v1'
ROLES=('background','character','foreground')

def prepare(scene,source):
    direction=(scene.get('script_worker_directions') or {}).get('parallax_instruction')
    if not direction:return None
    package=direction.get('layer_package')
    if not isinstance(package,dict):return None
    source=Path(source)
    digest=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
    source_sha=digest(source)
    if source_sha!=direction.get('source_sha256') or source_sha!=package.get('source_sha256'):
        raise ValueError('패럴럭스 레이어의 원화가 변경됐습니다.')
    duration=float(scene['end'])-float(scene['start'])
    timing=direction.get('timing') or {};start=float(timing.get('start_seconds',.15));end=float(timing.get('end_seconds',.95))
    window = scene.get('_editor_parallax_window')
    if window:
        start = window['start_frame'] / window['fps']
        end = (window['end_frame'] - 1) / window['fps']
        samples = (scene.get('wuxia_timeline') or {}).get('samples')
        if samples:
            duration = len(samples) / window['fps']
    if duration<=end:return {'contract':CONTRACT,'skipped':True,'reason':'씬 길이가 패럴럭스 동작 구간보다 짧습니다.'}
    with Image.open(source) as image:size=image.size
    layers=package.get('layers') or []
    if len(layers)!=3 or {x.get('role') for x in layers}!=set(ROLES):raise ValueError('패럴럭스에는 배경·인물·전경 레이어가 필요합니다.')
    specs=direction.get('layers') or []
    offsets={role:float(spec.get('planned_delta_x_at_1920x1080_px',0))/1920 for role,spec in zip(ROLES,reversed(specs))}
    runtime=[]
    for z,role in enumerate(ROLES):
        layer=next(x for x in layers if x['role']==role);path=Path(layer.get('path') or '')
        if not path.is_file() or digest(path)!=layer.get('sha256'):raise ValueError('패럴럭스 레이어 파일이 없거나 변경됐습니다.')
        with Image.open(path) as image:
            if image.size!=size:raise ValueError('패럴럭스 레이어 크기가 원화와 다릅니다.')
            alpha=image.convert('RGBA').getchannel('A').getextrema()
        if role=='background' and alpha[0]!=255:raise ValueError('패럴럭스 배경이 완전하지 않습니다.')
        if role!='background' and (alpha[0]==255 or alpha[1]==0):raise ValueError('패럴럭스 인물·전경은 투명 레이어여야 합니다.')
        def key(t,x):return {'t':t,'x':x,'y':0,'scale':1,'rotation':0,'opacity':100}
        dx=offsets[role]
        if abs(dx)>12/1920:raise ValueError('패럴럭스 이동 범위가 지침을 초과했습니다.')
        motion = [key(0,0)]
        if start > 0:
            motion.append(key(start/duration,0))
        motion.extend([key(end/duration,dx),key(1,dx)])
        runtime.append({'id':'parallax_'+role,'role':role,'z_index':z,'path':str(path.resolve()),'sha256':layer['sha256'],
                        'motion':motion})
    return {'contract':CONTRACT,'source_sha256':source_sha,'layers':runtime,'skipped':False}

def bind(prepared,runtime):
    if not runtime or runtime.get('skipped'):return prepared
    # Preserve the source edge in the subpixel strip revealed by lateral movement.
    # The opaque depth background covers this backing at every interior pixel.
    prepared['plan']['layers'] += [{k:v for k,v in layer.items() if k not in ('path','sha256')} for layer in runtime['layers']]
    prepared['layers'].update({layer['id']:Path(layer['path']) for layer in runtime['layers']})
    return prepared
