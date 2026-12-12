"""Planning contract only. Actual clips use the existing source-bound Flow queue."""
MODE = 'flow_all_scenes'

def applies(request):
    return request.get('production_mode') == MODE

def task_for(index, request, original):
    if not applies(request): return original
    if index == 0:
        return original + (' The user selected ALL SCENES AS FLOW VIDEO CLIPS. Every scene must provide '
            'target_duration_seconds between 3 and 8, summing exactly to the requested runtime. '
            'Budget short natural speech and the approximately 0.17-second spoken gap within each scene. '
            'Split long speech into coherent scenes before finalizing, never accelerate voices or repeat/freeze video. '
            'Use stationary characters and brief readable gestures, gaze, face or hand actions; no running cycles '
            'or posed characters sliding across scenery. All scenes will receive actual Flow clips later, including silent scenes. '
            'This step still creates only the script and timing plan, never footage.')
    if index == 2:
        return ('Use unchanged approved script and image cuts. Return {selections:[{cut_id,selected:true,reason,'
            'video_prompt:string,provider:"flow"}],quality_notes:[]}, one entry for EVERY cut in the SAME ORDER. '
            'ALL cuts are required Flow clips, including silent cuts. Preserve identity, costume, props, space and '
            'the first-frame source. Describe start/action/end states and contact timing over the scene budget. '
            'Prefer a fixed camera and readable small gestures, gaze and face changes. No character travel or running cycles. '
            'Include no dialogue, no narration, no subtitles, no captions, no music, no sound effects, no audio. '
            'Do not generate footage or AE directions. Prompt readiness is not completed video.')
    return original

def validate_stage(index, value, request):
    if not applies(request): return
    if index == 0:
        durations = [s.get('target_duration_seconds') for s in value['scenes']]
        if any(type(d) not in (int, float) or not 3 <= d <= 8 for d in durations):
            raise ValueError('전체 Flow 씬은 3~8초 시간 예산이 필요합니다.')
        seconds = request.get('duration_seconds') or request.get('duration_minutes', 15) * 60
        if abs(sum(durations) - seconds) > .1:
            raise ValueError('전체 Flow 씬 시간의 합이 확정한 전체 길이와 다릅니다.')
    if index == 2 and any(r.get('selected') is not True or r.get('provider') != 'flow' for r in value['selections']):
        raise ValueError('전체 씬 Flow 모드에서는 모든 컷을 Flow 영상으로 선택해야 합니다.')

def attach_plan(structure, request):
    if not applies(request): return
    scenes = structure['scenes']
    structure.update(production_mode=MODE, video_provider='flow', required_video_scene_count=len(scenes), video_scenes=len(scenes))
    for scene in scenes:
        scene.update(video_prompt_required=True, visual_type='video', video_generation_mode='flow')
