"""Bind native timeline support to this particular worker lease."""
SUPPORTED = {'wuxia_state_clip/v1', 'wuxia_cinematic/v1', 'wuxia_native_timeline/v6', 'wuxia_native_timeline/v1', 'wuxia_native_timeline/v2', 'wuxia_native_timeline/v3', 'wuxia_native_timeline/v4', 'wuxia_native_timeline/v5', 'wuxia_motion_auto/v1', 'wuxia_sword_aura/v1'}

def claim_acknowledgement(snapshot, metadata, token):
    required = metadata.get('required_worker_contract') or (metadata.get('input') or {}).get('required_worker_contract')
    timelines = [s['wuxia_timeline'] for s in snapshot.get('scenes', []) if s.get('wuxia_timeline')]
    if required in ('video_toon/v1','video_toon/v2'):
        from video_toon import validate
        scenes=[s for s in snapshot.get('scenes',[]) if s.get('video_toon')]
        if not scenes:raise ValueError('Video-toon worker contract lacks its source-bound composition')
        if required=='video_toon/v1' and any(s['video_toon']['contract']=='video_toon/v2' for s in scenes):raise ValueError('Event clock requires the updated video-toon worker')
        for scene in scenes:validate(scene,snapshot)
        companion=metadata.get('video_toon_companion_contract') or (metadata.get('input') or {}).get('video_toon_companion_contract')
        if companion==required:raise ValueError('Recursive video-toon companion contract')
        if companion:claim_acknowledgement(snapshot,{'required_worker_contract':companion},token)
        return {'worker_contract_ack': {'contract': required, 'lease_token': token}}
    if required == 'webtoon_review/v1':
        from worker.webtoon_review import validate_frozen_scene
        if snapshot.get('motion',{}).get('edit_mode')!='horizontal_webtoon' or not snapshot.get('scenes'): raise ValueError('Review worker requires its frozen source/voice plan')
        for scene in snapshot['scenes']: validate_frozen_scene(snapshot,scene)
        return {'worker_contract_ack': {'contract': required, 'lease_token': token}}
    if required == 'ae_scene_panels/v1':
        from scene_panel_composition import validate
        scenes = snapshot.get('scenes', [])
        panels = [scene for scene in scenes if 'scene_panel_composition' in scene]
        if not panels:
            raise ValueError('Panel worker contract has no frozen scene panels')
        for scene in panels:
            validate(scene, snapshot['motion'])
        companion = metadata.get('panel_companion_contract') or (metadata.get('input') or {}).get('panel_companion_contract')
        if companion == required or (not companion and (timelines or snapshot.get('ae_playbook') == 'wuxia_ae_playbook/v1'
                or any((s.get('source') or {}).get('metadata', {}).get('wuxia_anatomy_check') for s in scenes))):
            raise ValueError('Missing or invalid companion worker contract for mixed panel input')
        if companion:
            claim_acknowledgement(snapshot, {'required_worker_contract': companion}, token)
        return {'worker_contract_ack': {'contract': required, 'lease_token': token}}
    if required == 'wuxia_ae_playbook/v1':
        from wuxia_ae_playbook import enabled
        if not enabled(snapshot) or any(t.get('contract') not in SUPPORTED for t in timelines):
            raise ValueError('Unsupported frozen wuxia AE playbook input')
        return {'worker_contract_ack': {'contract': required, 'lease_token': token}}
    if any(t.get('state_clip_contract') for t in timelines) and required != 'wuxia_state_clip/v1':
        raise ValueError('State footage needs explicit worker acknowledgement')
    if any(t.get('contract') not in SUPPORTED for t in timelines):
        raise ValueError('Unsupported frozen wuxia native timeline')
    if required == 'wuxia_source_anatomy/v1':
        if timelines:
            raise ValueError('Mixed anatomy and native timeline contracts are unsupported')
        images = [s for s in snapshot.get('scenes', []) if s.get('source_kind') == 'image']
        for scene in images:
            metadata = (scene.get('source') or {}).get('metadata') or {}
            check = metadata.get('wuxia_anatomy_check') or {}
            if check.get('contract') != required or not metadata.get('sha256') or check.get('source_sha256') != metadata.get('sha256'):
                raise ValueError('Image lacks a source-bound anatomy check')
        if not images:
            raise ValueError('Anatomy contract lacks source images')
        return {'worker_contract_ack': {'contract': required, 'lease_token': token}}
    if required:
        if required not in SUPPORTED or not timelines:
            raise ValueError('Unsupported required wuxia worker contract')
        if required=='wuxia_state_clip/v1' and not any(t.get('state_clip_contract')=='wuxia_state_clip/v1' and any(s.get('clip') for s in t.get('states',[])) for t in timelines):raise ValueError('State footage contract lacks attached clips')
        if required=='wuxia_cinematic/v1' and not any(t.get('contract')=='wuxia_native_timeline/v6' and t.get('cinematic_plan') for t in timelines):raise ValueError('Cinematic contract lacks its frozen plan')
        if required=='wuxia_motion_auto/v1' and not any(t.get('auto_motion_policy',{}).get('actual_output_review_required') is True for t in timelines):
            raise ValueError('Automatic motion review contract has no matching scene policy')
        if required=='wuxia_sword_aura/v1' and not any(t.get('auto_motion_policy',{}).get('actual_output_review_required') is True and any(l.get('sword_aura') for s in t.get('states',[]) for l in s.get('ambient_loops',[])) for t in timelines):
            raise ValueError('Sword aura output review has no matching source-bound patches')
        return {'worker_contract_ack': {'contract': required, 'lease_token': token}}
    return {}
