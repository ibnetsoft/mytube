"""Opt-in shorts planning; existing longform requests and recordings are untouched."""
import copy

STRUCTURES = {'story_turn': 'event, consequential turn, resolved outcome',
              'problem_solution': 'concrete problem, useful solution, demonstrated result',
              'explain': 'specific question, essential explanation, memorable takeaway'}
PORTRAIT = ('Use native portrait 9:16 composition, one focal event per cut. Keep the visible face, acting hand and '
            'essential prop/contact/result readable together. Choose motivated close/medium relationship shots, '
            'not a squeezed panoramic ensemble. Preserve anatomy, identity, prop state and continuity. '
            'Leave lower subtitle space and keep important details away from the far-right edge. '
            'Use stationary characters with brief gestures, gaze or facial changes; no running cycles or sliding posed figures. '
            'No baked lettering, captions, UI or logos. Do not claim actual image inspection or reference attachment from a prompt.')

def is_shorts(request):
    return (request.get('output_format') or {}).get('mode') == 'shorts'

def manual_stage_context(job_id, context):
    """Inline opted-in shorts data once; preserve every instruction and old flows."""
    if not job_id.startswith('manual-') or not is_shorts(context.get('confirmed_settings') or {}):
        return None
    result = copy.deepcopy(context)
    settings = result['confirmed_settings']
    approved = result.get('approved_guidance') or ''
    if settings.get('_approved_guidance') == approved:
        settings.pop('_approved_guidance')
    guide = result.get('production_guidance') or ''
    if guide and guide in approved:
        result['approved_guidance'] = approved.replace(guide, '[Use production_guidance supplied above.]', 1)
    return result

def profile(request):
    if not is_shorts(request): return None
    raw = request.get('shorts_production') or {}
    seconds = raw.get('target_seconds')
    if (request['output_format'].get('version') != 1 or request['output_format'].get('aspect_ratio') != '9:16'
            or raw.get('version') != 1 or type(seconds) is not int or not 10 <= seconds <= 180 or raw.get('structure') not in STRUCTURES):
        raise ValueError('쇼츠는 9:16, 10~180초 목표와 대본 구성을 확인하세요.')
    return {'version': 1, 'target_seconds': seconds, 'structure': raw['structure']}

def planning(request):
    selected = profile(request)
    if not selected: return None
    target = selected['target_seconds']; hook = min(5, max(2, round(target * .1))); payoff = min(10, max(2, round(target * .15)))
    beats={'hook':hook,'core':target-hook-payoff,'payoff':payoff}
    assets=request.get('shopping_asset_plan') or {}
    if (request.get('web_brief') or {}).get('content_type')=='shopping_shorts' and assets.get('contract')=='shopping_asset_plan/v1':
        shots=assets.get('planned_shots') or []
        if shots and abs(sum(s['target_duration_seconds'] for s in shots)-target)<.001:
            beats={b:sum(s['target_duration_seconds'] for s in shots if s['shorts_beat']==b) for b in ('hook','core','payoff')}
    return {**selected, 'timing_basis': 'planned_not_recorded', 'beat_seconds': beats,
            'structure_direction': STRUCTURES[selected['structure']], 'dialogue_gap_seconds': .17,
            'image_direction': PORTRAIT}

def prepare_request(request):
    if request.get('mode') != 'new' or not is_shorts(request): return request
    selected = profile(request)
    return {**request, 'duration_seconds': selected['target_seconds'], 'duration_minutes': (selected['target_seconds']+59)//60,
            'manual_stages': request.get('production_mode') != 'nonverbal_preschool'}

def stage_task(index, request):
    plan = planning(request)
    if not plan: return ''
    common = f"\n[Shorts planning] Target {plan['target_seconds']} seconds; {plan['structure_direction']}. "
    from worker.shorts_resources import stage_task as resource_task
    common += resource_task(index, request)
    if index == 0:
        return common + ('Write an original hook -> core -> payoff with one central promise and a consequential ending. '
            'No long intro, repeated recap, filler or forced cliffhanger. Each scene must include shorts_beat '
            '(hook/core/payoff) and positive target_duration_seconds. Keep beats in that order, include all three, '
            'and make planned scene durations sum to the target. Budget speech, reading, action and motivated silence '
            'together, including about 0.17 seconds between actual spoken endings/onsets; never speed up existing recordings. '
            'This is a planned budget, not measured audio. Keep visual_action separate from spoken_blocks. '
            'Do not apply longform chapter lengths, minimum narration counts or all-scenes effect quotas.')
    if index in (1, 2):
        handoff = (' Current shorts handoff supports one uniquely linked cut per approved scene, in scene order. '
                   'Do not return multiple cuts for one scene: unsupported cuts cannot be registered. If more viewpoints are essential, flag the needed scene-plan revision rather than silently claiming it is deliverable. ') if index == 1 else ''
        return common + PORTRAIT + handoff + ' For selected video prompts specify the same 9:16 output, start/contact/reaction/end and preserve approved dialogue and clock.'
    return common + 'Preserve the planned portrait composition and finalized speech clock; do not add timing to fill a quota.'

def validate_script(value, request):
    plan = planning(request)
    if not plan: return
    scenes = value.get('scenes') or []; order = {'hook': 0, 'core': 1, 'payoff': 2}; beats = []
    for scene in scenes:
        beat = scene.get('shorts_beat'); seconds = scene.get('target_duration_seconds')
        if beat not in order or type(seconds) not in (int, float) or not 0 < seconds <= plan['target_seconds']:
            raise ValueError('쇼츠 씬마다 구성 구간과 계획 길이를 기록하세요.')
        beats.append(order[beat])
    if set(beats) != {0, 1, 2} or beats != sorted(beats) or abs(sum(s['target_duration_seconds'] for s in scenes)-plan['target_seconds']) > .25:
        raise ValueError('훅·핵심·결말 순서와 전체 목표 초를 확인하세요.')

def validate_image_handoff(value, workflow):
    expected = [s['scene_id'] for s in workflow['stages'][0]['output']['scenes']]
    if [c.get('scene_id') for c in value.get('cuts', [])] != expected:
        raise ValueError('현재 쇼츠 웹 등록은 승인된 씬 순서대로 씬마다 한 개의 컷을 연결해야 합니다.')

def attach(package, request):
    if not is_shorts(request): return package
    selected = profile(request); structure = package.setdefault('structure', {})
    from worker.shorts_resources import selection
    resource = selection(request)
    if resource:
        structure['shorts_resource'] = copy.deepcopy(resource)
        structure.setdefault('render_settings', {})['shorts_resource'] = copy.deepcopy(resource)
        package.setdefault('render_settings', {})['shorts_resource'] = copy.deepcopy(resource)
    structure['shorts_production'] = copy.deepcopy(selected)
    structure.setdefault('render_settings', {}).update(output_format=copy.deepcopy(request['output_format']), shorts_production=copy.deepcopy(selected), subtitle_pos_y=20, subtitle_max_chars='20', subtitle_font_size='8')
    package.setdefault('render_settings', {}).update(output_format=copy.deepcopy(request['output_format']), shorts_production=copy.deepcopy(selected))
    return package
