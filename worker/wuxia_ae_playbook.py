"""Execute and identify the authored effects in a frozen wuxia AE submission."""
import copy
import importlib
import math
from pathlib import Path

CONTRACT = 'wuxia_ae_playbook/v1'

EFFECT_NAMES = {
    'focus_glow': '국소 발광', 'light_sweep': '빛 이동', 'impact_flash': '충격 섬광',
    'impact_shake': '충격 흔들림', 'shock_ring': '충격 파동', 'energy_trail': '기운 흐름',
    'speedline_burst': '방사형 속도선', 'particle_burst': '입자 확산', 'debris_burst': '파편',
    'heat_distortion': '아지랑이', 'atmospheric_haze': '안개', 'warm_dust_motes': '먼지 입자',
    'subtle_vignette': '가장자리 명암', 'fireflies': '반딧불',
    'depth_background_blur': '배경 흐림', 'depth_foreground_blur': '전경 흐림', 'depth_background_haze': '배경 안개',
}

SOURCE_EFFECTS = (
    ('script_ae_original_luminance', 'script_ae_runtime', ('masked_luminance', 'masked_flash')),
    ('script_ae_traveling_light', 'script_ae_travel_runtime', ('masked_energy', 'masked_luminance_flow', 'masked_specular')),
    ('script_ae_masked_displacement', 'script_ae_displacement_runtime', ('masked_displacement', 'masked_fire', 'masked_vibration')),
    ('script_ae_typography', 'script_ae_typography_runtime', ()),
)


def enabled(snapshot):
    return snapshot.get('ae_playbook') == CONTRACT


def motion_progress(scene, action, effects=()):
    labels = list(dict.fromkeys(str(value).strip()[:110] for value in effects if value))
    return {'scene_number': scene['number'], 'scene_title': str(scene.get('title') or '')[:160],
            'action': action, 'effects': labels[:16]}


def source_approval(check, *receipts):
    sha = check['source_sha256']
    if check.get('excluded'):
        return {'excluded': True, 'source_sha256': sha}
    for receipt in receipts:
        if (isinstance(receipt, dict) and receipt.get('source_sha256') == sha
                and receipt.get('decision') in ('passed', 'failed', 'fail', 'uncertain', 'repair_required')
                and (receipt.get('decision') != 'passed' or receipt.get('passed') is True)):
            return receipt
    return None


def recorded_scene_plan(scene):
    """The saved, timed editor plan runs without a duplicate AI input inspection."""
    direction = copy.deepcopy(scene['prepared_direction'])
    direction['source'] = scene['source_kind']
    return {'number': scene['number'], 'scene': direction, 'ai': None,
            'evidence': ['frozen_saved_scene_direction'], 'continuity': {}}


def script_effects(scene, source_sha, direction, fps):
    """Merge native, timed operations authored against this exact source."""
    from ae_scene_effects import validate_effects

    authored = (scene.get('script_worker_directions') or {}).get('ae_instruction') or {}
    operations = authored.get('execution_effects') if isinstance(authored,dict) else []
    if not operations:
        return direction
    if authored.get('source_sha256') != source_sha:
        raise ValueError('AE 효과 좌표가 다른 원화에 연결되어 있습니다.')
    if not isinstance(operations, list):
        raise ValueError('저장된 AE 실행 효과의 형식을 확인해 주세요.')
    duration = scene['end'] - scene['start']
    result = copy.deepcopy(direction)
    merged = {effect['type']: effect for effect in result.get('effects', [])}
    current = set()
    for item in operations:
        if not isinstance(item, dict) or item.get('type') not in EFFECT_NAMES or item['type'] in current:
            raise ValueError('지원되는 AE 실행 효과를 컷당 종류별로 한 번씩 저장해 주세요.')
        effect = copy.deepcopy(item)
        start = effect.pop('start_seconds', 0)
        end = effect.pop('end_seconds', duration)
        if any(type(value) not in (float, int) or not math.isfinite(value) for value in (start, end)) or not 0 <= start < end <= duration + 1e-7 or (end - start) * fps < 3 - 1e-7:
            raise ValueError('AE 효과 시간이 확정 컷 구간과 맞지 않습니다.')
        effect.update(start=start / duration, end=min(1, end / duration))
        current.add(effect['type'])
        merged[effect['type']] = effect
    result['effects'] = list(merged.values())
    validate_effects({'camera': result['keys'], 'effects': result['effects'],
                      'layers': [{'id': 'original', 'role': 'background'}]})
    return result


def direct_effect_names(direction):
    return [EFFECT_NAMES.get(effect['type'], effect['type']) for effect in direction.get('effects', [])]


def prepare_authored(scene, source, directory, direction, download, project_id):
    from script_ae_parallax import prepare as prepare_parallax

    saved = scene.get('script_worker_directions') or {}
    authored = saved.get('ae_instruction') or {}
    if not isinstance(authored,dict):
        return {}, direct_effect_names(direction), ['기존 대본 지시에 실행 값이 없습니다.']
    runtimes, labels, issues, handled = {}, [], [], set()
    for module_name, key, kinds in SOURCE_EFFECTS:
        module = importlib.import_module(module_name)
        try:
            runtime = module.prepare(scene, source) if not kinds else module.prepare(scene, source, directory / key)
        except (OSError, ValueError) as error:
            issues.append(str(error))
            continue
        if not runtime:
            continue
        if runtime.get('skipped'):
            issues.append(runtime['reason'])
            continue
        runtimes[key] = runtime
        handled.update(kinds)
        if not kinds:
            labels.append(f'효과 글자 “{runtime["text"]}”')
        for reason in ('heat_skipped_reason', 'omitted_effect_reason'):
            if runtime.get(reason):
                handled.add('masked_heat' if reason == 'heat_skipped_reason' else 'masked_flash')
                issues.append(runtime[reason])

    if handled and authored.get('title'):
        labels.append(authored['title'])
    if saved.get('ae_typography_instruction') and 'script_ae_typography_runtime' not in runtimes:
        issues.append('효과 글자의 확인된 위치와 접촉 시각이 필요합니다.')
    legacy = [e for e in (authored.get('effects') or []) if isinstance(e, dict) and e.get('kind') not in handled]
    covered = {e.get('source_effect_kind', e.get('type')) for e in (authored.get('execution_effects') or []) if isinstance(e, dict)}
    missing = [e.get('target') or e.get('kind') for e in legacy if e.get('kind') not in covered]
    if missing:
        issues.append('실행 값이나 마스크가 필요한 AE 지시 · ' + ', '.join(str(item) for item in missing))
    if saved.get('parallax_instruction'):
        try:
            states = (scene.get('wuxia_timeline') or {}).get('states', [])
            if states and (len(states) != 1 or states[0].get('clip') or states[0].get('dialogue_mouths') or states[0].get('ambient_loops')):
                raise ValueError('상태 컷·입모양·보조 레이어와 함께 쓸 패럴럭스는 해당 상태별 레이어 연결이 필요합니다.')
            instruction = copy.deepcopy(saved['parallax_instruction'])
            for layer in (instruction.get('layer_package') or {}).get('layers', []):
                storage_key = layer.get('gcs_path') or layer.get('storage_path')
                if storage_key:
                    if not str(storage_key).startswith(f'std-projects/{project_id}/'):
                        raise ValueError('패럴럭스 레이어가 현재 프로젝트에 속하지 않습니다.')
                    layer['path'] = str(download({'metadata': {**layer, 'gcs_path': storage_key}},
                                                 f'parallax-{scene["number"]}-{layer["role"]}'))
            depth = prepare_parallax({**scene, 'script_worker_directions': {**saved, 'parallax_instruction': instruction}}, source)
            if depth and not depth.get('skipped'):
                runtimes['script_ae_parallax_runtime'] = depth
                labels.append('전경·인물·배경 3단 패럴럭스')
            else:
                issues.append((depth or {}).get('reason') or '원화에 연결된 패럴럭스 레이어 3개가 필요합니다.')
        except (OSError, ValueError, KeyError) as error:
            issues.append(str(error))
    labels.extend(direct_effect_names(direction))
    return runtimes, labels, list(dict.fromkeys(issues))


def bind_prepared(prepared, scene):
    from script_ae_parallax import bind

    for _, key, _ in SOURCE_EFFECTS:
        if scene.get('_' + key):
            prepared['plan'][key] = scene['_' + key]
    return bind(prepared, scene.get('_script_ae_parallax_runtime'))


def native_jsx(plan):
    return '\n'.join(importlib.import_module(module_name).jsx(plan[key])
                     for module_name, key, _ in SOURCE_EFFECTS if plan.get(key))


def check_output(output, voice, scene, fps, pcm, digest, reference, *, mix_reference=None):
    import numpy as np
    from ae_scene_production import _video_info

    duration = scene['end'] - scene['start']
    video = _video_info(output)
    if video['frames'] < 1 or abs(video['fps'] - fps) > .01 or abs(video['duration'] - duration) > 2/fps:
        raise ValueError('AE 컷 출력의 프레임 속도 또는 길이가 확정 시계와 다릅니다.')
    audio_path, audio_start = mix_reference or (voice, scene['start'])
    expected = pcm(audio_path, audio_start, duration)
    actual = pcm(output)
    length = min(len(expected), len(actual))
    if not length or abs(len(actual)/8000 - duration) > .12 or (mix_reference and abs(len(expected)/8000 - duration) > .12):
        raise ValueError('AE 컷 출력의 오디오 길이가 확정 시계와 다릅니다.')
    error = float(np.mean((expected[:length] - actual[:length]) ** 2) / max(1, np.mean(expected[:length] ** 2)))
    if not math.isfinite(error) or error > (.025 if mix_reference else .12):
        raise ValueError('AE 컷 출력의 오디오가 등록된 최종 믹스와 다릅니다.' if mix_reference else 'AE 컷 출력의 확정 음성이 원본과 다릅니다.')
    return {'passed': None, 'status': 'completed_with_notes', 'method': 'decoded_output_clock_and_delivered_mix' if mix_reference else 'decoded_output_clock_and_recorded_voice',
            'audio_relative_error': error, 'render_sha256': digest(output), 'source_preview_sha256': digest(reference),
            'final_voice_sha256': digest(voice), 'batches': []}


def apply_boundaries(snapshot, rows, directory, fresh, report, note):
    """Use the previous rendered frame over the incoming shot's existing clock."""
    from ae_media_utils import ffmpeg, run
    from ae_scene_production import _video_info

    directory.mkdir(parents=True, exist_ok=True)
    result = list(rows)
    scenes = snapshot['scenes']
    fps = snapshot['motion']['fps']
    directions = {'left_to_right': 'slideright', 'right_to_left': 'slideleft',
                  'top_to_bottom': 'slidedown', 'bottom_to_top': 'slideup'}
    transitions = {'dissolve': 'fade', 'crossfade': 'fade', 'dip_black': 'fadeblack',
                   'punch_zoom': 'zoomin', 'blur': 'hblur'}
    for index, (previous, scene) in enumerate(zip(scenes, scenes[1:]), 1):
        transition = (previous.get('script_worker_directions') or {}).get('outgoing_transition') or {}
        kind = transition.get('effect')
        if not kind or kind in ('hard_cut', 'cut', 'none') or transition.get('execution_owner') == 'video_clip_internal_edit':
            continue
        if any((sample.get('transition') or {}).get('kind') not in (None, 'none')
               for shot in (previous, scene) for sample in (shot.get('wuxia_timeline') or {}).get('samples', [])):
            continue  # An explicit native editor transition takes precedence.
        if (transition.get('from_cut_id') != previous.get('cut_id') or transition.get('to_cut_id') != scene.get('cut_id')
                or transition.get('blocked_cut_ids') or transition.get('readiness') == 'blocked_source'):
            note(snapshot, previous, 'authored_transition', '화면전환과 인접한 컷 연결을 확인해 주세요.')
            continue
        effect = directions.get(transition.get('direction')) if kind in ('slide', 'push') else transitions.get(kind)
        seconds = transition.get('duration_seconds')
        if not effect or type(seconds) not in (int, float) or not math.isfinite(seconds) or not 0 < seconds <= 1:
            note(snapshot, previous, 'authored_transition', '화면전환 유형 또는 길이를 연결해 주세요.')
            continue
        boundary_frames = min(max(1, round(seconds * fps)), math.floor(min(previous['end'] - previous['start'], scene['end'] - scene['start']) * fps / 2))
        if boundary_frames < 1:
            note(snapshot, previous, 'authored_transition', '화면전환을 표시할 프레임이 부족합니다.')
            continue
        seconds = boundary_frames / fps
        incoming = Path(rows[index]['path'])
        last = Path(rows[index-1]['last_frame'])
        info = _video_info(incoming)
        still = incoming.suffix.lower() in ('.png', '.jpg', '.jpeg', '.webp')
        frame_count = math.ceil(scene['end'] * fps - 1e-7) - math.ceil(scene['start'] * fps - 1e-7)
        if frame_count < 1:
            raise ValueError(f'{scene["number"]}씬 화면전환 입력에 유효한 프레임이 없습니다.')
        width = info['width'] + info['width'] % 2
        height = info['height'] + info['height'] % 2
        target = directory / f'into-{scene["number"]}.mp4'
        source_args = ['-loop', '1', '-framerate', str(fps)] if still else []
        graph = (f'[0:v]scale={width}:{height},setsar=1,format=yuv444p,fps={fps},settb=1/{fps}[a];'
                 f'[1:v]scale={width}:{height},setsar=1,format=yuv444p,fps={fps},settb=1/{fps}[b];'
                 f'[a][b]xfade=transition={effect}:duration={seconds:.9f}:offset=0[v]')
        label = transition.get('effect_label') or kind
        fresh(); report(scene, f'{previous["number"]}→{scene["number"]}씬 화면전환 합성', [label])
        run([ffmpeg(), '-v', 'error', '-y', '-filter_complex_threads', '1', '-loop', '1', '-framerate', str(fps),
             '-i', str(last), *source_args, '-i', str(incoming), '-filter_complex', graph, '-map', '[v]',
             '-frames:v', str(frame_count), '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', str(target)])
        final = _video_info(target)
        if final['frames'] != frame_count or abs(final['fps'] - fps) > .01:
            raise ValueError(f'{scene["number"]}씬 화면전환 결과의 프레임 시계가 달라졌습니다.')
        result[index] = {**rows[index], 'path': str(target), 'authored_transition': {'effect': label, 'frames': boundary_frames}}
    return result


def timeline_effect_names(scene):
    timeline = scene.get('wuxia_timeline') or {}
    samples = timeline.get('samples') or []
    labels = []
    if any(sample.get('motion', {}).get('active') for sample in samples):
        labels.append('카메라 이동·줌' if any(any(sample['motion'].get(key) != value for key, value in [('dx', 0), ('dy', 0), ('scale', 1)]) for sample in samples if sample.get('motion', {}).get('active')) else '열기 왜곡')
    if any(sample.get('transition', {}).get('kind') not in (None, 'none') for sample in samples):
        labels.append('씬 화면전환')
    states = timeline.get('states') or []
    if any(state.get('dialogue_mouths') for state in states):
        labels.append('대사 입모양')
    if scene.get('ambient_loops'):
        labels.append('원화 속 레이어 움직임')
    if timeline.get('graphics'):
        labels.append('말풍선·화면 글자')
    if timeline.get('cinematic_plan'):
        labels.append('시네마틱 연출')
    return labels

def outgoing_boundary(scene, video, next_source, next_scene, spec, directory, fps):
    """Render the outgoing effect into the edited cut's last frames only."""
    from ae_media_utils import ffmpeg, run
    from ae_scene_production import _video_info
    from motion_media_storage import media_directory

    kinds = {'dissolve': ('fade', '디졸브'), 'blur': ('hblur', '흐려지는 화면전환'),
             'slide_left': ('slideleft', '왼쪽 밀기'), 'slide_right': ('slideright', '오른쪽 밀기'),
             'dip_black': ('fadeblack', '검정 페이드')}
    kind = spec.get('effect', '')
    seconds = spec.get('seconds')
    if kind not in kinds or type(seconds) not in (int,float) or not 0 < seconds <= 1:
        raise ValueError('화면전환 종류와 1초 이내의 시간을 지정해 주세요.')
    info = _video_info(video)
    frames = info['frames']
    duration_frames = min(max(1, round(seconds*fps)), frames//2)
    if duration_frames < 2:
        raise ValueError('화면전환을 넣을 시간이 부족합니다.')
    width, height = info['width'], info['height']
    transform = f'scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv444p,fps={fps},settb=1/{fps}'
    effect, label = kinds[kind]
    graph = f'[0:v]{transform}[a];[1:v]{transform}[b];[a][b]xfade=transition={effect}:duration={duration_frames/fps:.9f}:offset={(frames-duration_frames)/fps:.9f}[v]'
    target = media_directory(directory)/'outgoing-ae.mp4'
    run([ffmpeg(),'-v','error','-y','-filter_complex_threads','1','-i',str(video),'-loop','1','-framerate',str(fps),
         '-i',str(next_source),'-filter_complex',graph,'-map','[v]','-frames:v',str(frames),'-c:v','libx264',
         '-pix_fmt','yuv420p',str(target)])
    if _video_info(target)['frames'] != frames:
        raise ValueError('화면전환 전후의 씬 프레임 수가 다릅니다.')
    return target, f'{scene["number"]}→{next_scene["scene"]}씬 {label}'
