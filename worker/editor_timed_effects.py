"""Bind individually selected editor directions to the confirmed scene frame clock."""
import math


OUTGOING = frozenset(('flashback', 'return_present', 'match_dissolve', 'color_dissolve',
                      'object_wipe', 'defocus_cut', 'slide_blur', 'snow_transition'))

# Each entry names the AE operations that can express this catalog choice.
# Operations sharing a native type remain separate layers with their own region and clock.
OVERLAYS = {
    'local_glow': ('focus_glow',), 'glow': ('focus_glow',), 'light_pulse': ('light_pulse',),
    'reflected_light': ('focus_glow', 'light_sweep'), 'blade_reflection': ('light_sweep',),
    'energy_release': ('energy_trail', 'particle_burst'), 'energy_flow': ('energy_trail', 'light_sweep'),
    'energy_convergence': ('converging_particles',), 'energy_wave': ('shock_ring',),
    'aura': ('focus_glow', 'energy_trail'), 'lightning': ('lightning',), 'embers': ('particle_burst',),
    'impact_flash': ('impact_flash',), 'debris_burst': ('debris_burst',),
    'impact_dust': ('warm_dust_motes', 'particle_burst'), 'shock_wave': ('shock_ring', 'speedline_burst'),
    'attack_lines': ('speedline_burst',), 'afterimage': ('afterimage',), 'contact_light': ('focus_glow',),
    'firelight': ('light_pulse',), 'steam': ('atmospheric_haze',), 'fog': ('atmospheric_haze',),
    'rain': ('rain',), 'snow': ('snow',), 'rain_ripple': ('shock_ring',), 'vignette': ('subtle_vignette',),
}
ADDITIONAL_NATIVE = frozenset(('light_pulse', 'converging_particles', 'lightning', 'rain', 'snow', 'afterimage'))
NEEDS_SOURCE = {
    'heat_refraction':'배경·소품의 열기 영역 마스크', 'instant_reveal':'공개 전후의 원화 또는 분리 레이어',
    'hatching':'보호 영역을 확인한 해칭 패치', 'shadow_motion':'분리된 그림자 레이어와 움직임 마스크',
    'world_text':'표시할 세계관 문구와 배치', 'action_typography':'효과 글자 문구와 배치',
    'info_panel':'표시할 패널 문구와 배치', 'lip_sync':'녹음에 연결된 입모양 패치',
    'eye_blink':'해당 인물의 눈 패치', 'hair_wind':'머리카락 움직임 패치', 'cloth_wind':'옷자락 움직임 패치',
    'body_tremble':'떨림을 적용할 인물 레이어', 'fist':'주먹을 쥐기 전후의 손 자세',
    'prop_motion':'움직일 소품의 분리 레이어 또는 자세 패치', 'hand_loop':'반복할 손동작 패치',
    'leaf_motion':'나뭇잎 움직임 패치', 'flag_motion':'깃발 움직임 패치', 'parallax':'거리별로 분리된 배경·인물·전경',
    'popup_closeup':'클로즈업 패널 패치', 'popup_exit':'등장·퇴장할 패널 패치', 'panel_bounce':'움직일 패널 레이어',
}


def freeze_window(choice, scene_seconds, fps, frame_count=None):
    label = choice.get('label') or choice['id']
    seconds, at = choice['duration_seconds'], choice['at']
    if (type(seconds) not in (int, float) or not .1 <= seconds <= scene_seconds + 1
            or type(at) not in (int, float) or not 0 <= at <= 1 or fps not in (24, 30)
            or not math.isfinite(scene_seconds) or scene_seconds <= 0):
        raise ValueError(f'{label} 시작 지점과 지속시간을 확인해 주세요.')
    count = math.floor(scene_seconds * fps + 1e-7) if frame_count is None else frame_count
    if type(count) is not int or count < 1:
        raise ValueError(f'{label}의 확정 프레임 수를 확인해 주세요.')
    span = math.floor(seconds * fps + .5)
    start = count - span if choice['id'] in OUTGOING else math.floor(at * scene_seconds * fps + .5)
    if start < 0 or span < 2 or start + span > count:
        raise ValueError(f'{label} 구간이 씬 길이에 맞지 않습니다. 시작 지점이나 지속시간을 조정해 주세요.')
    return dict(start_frame=start, end_frame=start+span, fps=fps, duration_seconds=seconds)


def stage_overlay(scene, choice, window, revision):
    from ae_scene_effects import validate_effects
    duration = scene['end'] - scene['start']
    frames = window['fps'] * duration
    effects = revision.get('effects') or []
    if (not effects or len({e['type'] for e in effects}) != len(effects)
            or any(effect['type'] not in OVERLAYS[choice['id']] for effect in effects)
            or any(revision.get(key) for key in ('torch','bubble','camera','transition','remove'))):
        raise ValueError(f'{choice["label"]}에 맞는 AE 효과와 대상 영역을 확인해 주세요.')
    if choice['id'] == 'afterimage' and (scene.get('source_kind') != 'video' or scene.get('wuxia_timeline')):
        raise ValueError('잔상에 사용할 움직이는 원본 영상 또는 분리된 자세가 필요합니다.')
    for raw in effects:
        effect = {k:v for k,v in raw.items() if k not in ('start_seconds','end_seconds')}
        effect.update(start=window['start_frame']/frames, end=min(1,window['end_frame']/frames),
                      start_frame=window['start_frame'], end_frame=window['end_frame'],
                      center=[choice['x'],choice['y']], direction_id=choice['id'])
        # These editor-only shapes use the same bounded geometry, color, intensity and reason fields.
        validation_type = 'focus_glow' if effect['type'] in ADDITIONAL_NATIVE else effect['type']
        validate_effects({'effects':[{**effect,'type':validation_type}]})
        scene.setdefault('_editor_timed_effects', []).append(effect)


def bind_timed_editor_plan(scene, plan):
    if scene.get('editor_image_motion') and not scene.get('_editor_camera') and not scene.get('_editor_whip_pan'):
        plan['editor_image_motion'] = scene['editor_image_motion']
    for key in ('editor_timed_effects','editor_timed_cameras'):
        if scene.get('_' + key):
            plan[key] = scene['_' + key]


def validate_timed_overlays(plan, duration, fps):
    from ae_scene_effects import validate_effects
    effects = plan.get('editor_timed_effects', [])
    if not isinstance(effects, list) or len(effects) > sum(len(types) for types in OVERLAYS.values()):
        raise ValueError('편집된 AE 효과 목록을 확인해 주세요.')
    seen = set()
    for e in effects:
        if not isinstance(e, dict) or not isinstance(e.get('direction_id'), str):
            raise ValueError('편집된 AE 효과의 종류를 확인해 주세요.')
        ident, kind = e['direction_id'], e.get('type')
        if kind not in OVERLAYS.get(ident, ()) or (ident, kind) in seen:
            raise ValueError('선택한 연출과 AE 효과의 연결을 확인해 주세요.')
        seen.add((ident, kind))
        start, end = e.get('start_frame'), e.get('end_frame')
        if (type(start) is not int or type(end) is not int or start < 0 or end - start < 2
                or end > math.floor(duration * fps + 1e-7)):
            raise ValueError('편집된 AE 효과 구간이 렌더 프레임 범위를 벗어났습니다.')
        validation_type = 'focus_glow' if kind in ADDITIONAL_NATIVE else kind
        validate_effects({'effects':[{**e, 'type':validation_type}]})
