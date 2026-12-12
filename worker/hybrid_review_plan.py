"""Compile directing decisions into cut work orders without submitting production.

The director chooses a method from the intended visible change and reviewed source.
This module enforces the shared clock, original speech and Flow-only generation.
It does not infer acting from keywords or call a renderer/generation provider.
"""
from pathlib import Path
import argparse
import hashlib
import json

CONTRACT = 'hybrid_psd_review_plan/v1'

def fingerprint(value):
    return hashlib.sha256(json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()).hexdigest()

def compile_work_orders(plan, film):
    def require(test, reason):
        if not test: raise ValueError(reason)
    require(plan.get('contract') == CONTRACT, 'Hybrid directing contract required')
    require(plan.get('stage') == 'planning', 'This compiler prepares work orders only')
    require(plan.get('fps') == film['fps'] == 24 and plan.get('frames') == round(film['duration']*24), 'Original frame clock changed')
    require(plan.get('audio_sha256') == film['audio_sha256'], 'Reference mix identity changed')
    require(plan.get('voice_timeline_sha256') == fingerprint(film['voice_timeline']), 'Approved voice words/recordings/timing changed')
    require(plan.get('source_text_sha256') == fingerprint(film['source_text']), 'Original dialogue ledger changed')
    require(plan.get('subtitles_sha256') == fingerprint(film['subtitles']), 'Approved subtitle words/clock changed')
    require(plan.get('generated_video_provider') == 'flow', 'New generated footage must use Flow')
    require(plan.get('final_compositor') == 'ae', 'Shared final composition path required')
    require(plan.get('cuts') and len(plan['cuts']) <= 200, 'Cut decisions required')
    cursor=0;seen=set();orders=[]
    for cut in plan['cuts']:
        identity=cut.get('id');start=cut.get('start_frame');end=cut.get('end_frame');method=cut.get('method')
        require(isinstance(identity,str) and identity and identity not in seen,'Unique parent-bound cut identity required')
        require(type(start) is int and type(end) is int and start==cursor and end>start and end<=plan['frames'],'Cuts must cover one contiguous integer frame clock')
        require(method in ('motion','ae','flow'),'Choose Motion, AE or Flow per cut')
        for name in ('purpose','visible_change','method_reason','acceptance','repair'):
            require(isinstance(cut.get(name),str) and bool(cut[name].strip()),'Scene-specific decision required: '+name)
        require(cut.get('character_travel') is False,'Characters must remain established in place')
        require(cut.get('source_assets') and all(s in film['assets'] for s in cut['source_assets']),'Use actual reviewed source assets')
        preparations=cut.get('prepare',[])
        require(isinstance(preparations,list) and all(isinstance(v,str) and v.strip() for v in preparations),'Source preparation requirements must be explicit')
        require(cut.get('fallback_requires_new_revision') is True,'Repair must preserve an explicit reviewed route revision')
        if method=='flow':
            require(cut.get('provider')=='flow','Generated video provider must be Flow')
            require(cut.get('source_generation_seconds')==8,'Use current Flow 8-second source workflow')
            require(cut.get('use_normal_speed') is True and cut.get('discard_generated_audio') is True,'Protect original speech; no stretching or generated speech')
            require(isinstance(cut.get('flow_prompt'),str) and bool(cut['flow_prompt'].strip()),'Source-bound Flow action direction required')
        if method=='motion':
            require(cut.get('motion_controls') and isinstance(cut['motion_controls'],list),'Specific editable motion controls required')
            require(cut.get('review_actual_alpha_and_underlay') is True,'Motion parts need actual alpha and clean underlay review')
        orders.append({'id':identity,'method':method,'provider':cut.get('provider'),'frames':end-start,
            'global_start_frame':start,'global_end_frame':end,'source_assets':cut['source_assets'],
            'stage':'source_preparation' if preparations else 'awaiting_renderer_preflight',
            'prepare':preparations,'purpose':cut['purpose'],'visible_change':cut['visible_change'],
            'acceptance':cut['acceptance'],'repair':cut['repair'],
            'audio_policy':'mute_intermediates_reuse_locked_voice_once_remix_sfx_from_actual_anchors',
            'instruction':cut,'submission_authorized_by_compiler':False})
        cursor=end;seen.add(identity)
    require(cursor==plan['frames'],'Plan does not cover the complete approved clock')
    return {'contract':'hybrid_psd_review_work_orders/v1','stage':'planning','plan_sha256':fingerprint(plan),
        'fps':24,'frames':cursor,'duration_seconds':cursor/24,'audio_sha256':plan['audio_sha256'],
        'voice_timeline_sha256':plan['voice_timeline_sha256'],'final_mix_state':'to_be_locked_after_actual_action_review','final_compositor':'ae','generated_video_provider':'flow','orders':orders,
        'production_submitted':False,'actual_new_media_reviewed':False}

if __name__=='__main__':
    parser=argparse.ArgumentParser(description='Prepare source-bound cut work orders; never submit media generation')
    parser.add_argument('plan');parser.add_argument('--film',required=True);parser.add_argument('--out',required=True)
    args=parser.parse_args();read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
    result=compile_work_orders(read(args.plan),read(args.film));target=Path(args.out)
    if target.exists() and read(target)!=result:raise ValueError('Preserve earlier work orders; use a new revision')
    target.parent.mkdir(parents=True,exist_ok=True);target.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({'stage':result['stage'],'cuts':len(result['orders']),'frames':result['frames'],'production_submitted':False}))
