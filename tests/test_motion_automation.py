import copy
import hashlib
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'worker'))
from motion_automation_worker import NeedsReview, unseal, validate_direction, renderer_cache_is_current


def test_effectcraft_recovery_rejects_old_visuals_without_invalidating_ae():
    from effectcraft_compatibility import VERSION
    from services.video_playback_policy import POLICY
    frozen={'renderer':{'engine':'effectcraft'}}
    assert not renderer_cache_is_current(frozen,{})
    assert not renderer_cache_is_current(frozen,{'effectcraft_compatibility':'previous'})
    assert renderer_cache_is_current(frozen,{'effectcraft_compatibility':VERSION,'video_playback_policy':POLICY})
    assert not renderer_cache_is_current({'renderer':{'engine':'ae'}},{})
    assert renderer_cache_is_current({'renderer':{'engine':'ae'}},{'video_playback_policy':POLICY})

def snapshot(mode='ae_only'):
    return {'version':1,'motion':{'version':1,'enabled':True,'aspect':'9:16','fps':24,'automation':{'mode':mode,'max_ai_clips':1,'max_ai_seconds':5}},
            'model_ref':{'id':'provider'} if mode=='hybrid' else None,
            'scenes':[{'number':1,'start':0,'end':20,'source_kind':'image'}]}

def sealed(value):
    raw=json.dumps(value,separators=(',',':'))
    return {'snapshot_json':raw,'fingerprint':hashlib.sha256(raw.encode()).hexdigest()}

def direction():
    return {'status':'ready','scene':{'source':'image','fit':'contain','direction':'Preserve the original face; slow push.',
        'keys':[{'t':t,'x':.5,'y':.5,'scale':1+t*.05,'rotation':0,'opacity':100} for t in (0,1)],'effects':[],'transition':'cut'},
        'evidence':['Original has an orange coat against a blue background.'],
        'continuity':dict(entry='Wide blue room',exit='Orange coat center',screen_direction='Maintain left to right',lighting='Blue ambient'), 'ai':None}

def test_frozen_input_and_mode_boundaries():
    s=snapshot();assert unseal(sealed(s))==s
    bad=sealed(s);bad['snapshot_json']+=' ';pytest.raises(NeedsReview,unseal,bad)
    for mutate in [lambda s:s.update(model_ref={'id':'x'}),lambda s:s['scenes'][0].update(start=.01),lambda s:s['scenes'][0].update(source_kind='unknown'),lambda s:s['scenes'].append(s['scenes'][0].copy())]:
        value=copy.deepcopy(s);mutate(value);pytest.raises(NeedsReview,unseal,sealed(value))


@pytest.mark.parametrize('duration', [18, 180])
def test_paragraph_scene_recorded_timing_accepts_inclusive_bounds(duration):
    s=snapshot()
    s['scenes'][0].update(end=duration, creative_reference={'paragraph_scene_timing': {'min_seconds':18,'max_seconds':180}})
    assert unseal(sealed(s)) == s


@pytest.mark.parametrize('duration', [17.99, 180.01, 240])
def test_paragraph_scene_recorded_timing_blocks_out_of_bounds_before_production(duration):
    s=snapshot()
    s['scenes'][0].update(end=duration, creative_reference={'paragraph_scene_timing': {'min_seconds':18,'max_seconds':180}})
    with pytest.raises(NeedsReview, match='18~180'):
        unseal(sealed(s))

def test_ae_only_never_accepts_generated_insert():
    s=snapshot();response=direction();assert validate_direction(response,s['scenes'][0],s,[])['ai'] is None
    response['ai']={'start':0,'duration':3,'prompt':'Keep exact identity; wind only.'}
    pytest.raises(NeedsReview,validate_direction,response,s['scenes'][0],s,[])

def test_hybrid_enforces_shared_clip_budget_and_actual_evidence():
    s=snapshot('hybrid');r=direction();r['ai']={'start':0,'duration':4,'prompt':'Original coat moves subtly; exact face.'}
    assert validate_direction(r,s['scenes'][0],s,[])['ai']['duration']==4
    pytest.raises(NeedsReview,validate_direction,r,s['scenes'][0],s,[{'ai':r['ai']}])
    r['ai']['duration']=5;pytest.raises(NeedsReview,validate_direction,r,s['scenes'][0],s,[])
    r['ai']=None;r['evidence']=[];pytest.raises(NeedsReview,validate_direction,r,s['scenes'][0],s,[])

def test_fast_cut_effects_need_visible_output_frames():
    s=snapshot();r=direction();r['scene']['effects']=[dict(type='impact_flash',start=.5,end=.501,intensity=.4,center=[.5,.5],radius=.3,color=[1,1,1])]
    pytest.raises(NeedsReview,validate_direction,r,s['scenes'][0],s,[])

def test_dashboard_counts_only_reviewed_automatic_outputs():
    from worker.local_media_dashboard import summarize
    item=summarize({'id':'job','metadata':{'kind':'motion_automation','state':'complete','total_scenes':2,
        'results':[{'review':{'passed':True}},{'review':{'passed':False}}]}})
    assert item['group']=='completed' and item['done']==1 and item['total']==2

def test_supervisor_dispatches_automation_without_a_manual_editor():
    from worker.local_media_supervisor import role_command
    command=role_command('motion_automation')
    assert command[-1]=='--once' and command[2].endswith('motion_automation_worker.py')
    assert command[command.index('--engine')+1]=='ae'  # Existing frozen queue keeps its engine.
    with pytest.raises(ValueError,match='비활성화'):
        role_command('filmcraft')

def test_local_psd_preparation_supplies_native_layer_paths_and_rejects_changes(tmp_path):
    from PIL import Image
    from ae_scene_animation import canonical_plan_sha256
    from motion_automation_worker import native_preparation,digest
    background=tmp_path/'background.png';character=tmp_path/'character.png'
    Image.new('RGBA',(32,32),'blue').save(background);Image.new('RGBA',(32,32),(255,0,0,128)).save(character)
    plan={'width':32,'height':32,'layers':[{'id':'bg','role':'background'},{'id':'person','role':'character'}]}
    sha=canonical_plan_sha256(plan)
    prepared={'plan':plan,'plan_sha256':sha,'review':{'passed':True,'critical_issues':[],'plan_sha256':sha},
        'files':[{'role':'background_plate','path':background,'sha256':digest(background)},
                 {'role':'layer','layer_id':'person','path':character,'sha256':digest(character)}]}
    native=native_preparation(prepared)
    assert native['layers']=={'bg':background,'person':character}
    Image.new('RGBA',(32,32),'black').save(character)
    pytest.raises(NeedsReview,native_preparation,prepared)


def test_supervised_job_scope_keeps_normal_queue_guards(monkeypatch):
    import ae_highlight_worker as ae
    from motion_automation_worker import process_one
    seen={}
    class Empty:
        def json(self):return []
    def request(method,url,headers,**kwargs):
        seen.update(kwargs['params']);return Empty()
    monkeypatch.setattr(ae,'_supabase',lambda:('https://example.invalid',{}))
    monkeypatch.setattr(ae,'_request',request)
    target='91c265fe-12cf-4788-ba1d-e3eae9a3b2fe'
    assert process_one('ae',target) is False
    assert seen['id']=='eq.'+target
    assert seen['metadata->>enabled']=='eq.true'
    assert seen['workflow_project.submitted_at']=='not.is.null'
    assert 'or' in seen and 'retry_after' in seen['and']
    with pytest.raises(ValueError):process_one('ae','not-a-uuid')


def test_story_auto_foley_headroom_is_bounded_and_respects_speech_and_manual_mix(tmp_path):
    import wave
    from motion_automation_worker import story_foley_gain
    path=tmp_path/'level.wav'
    with wave.open(str(path),'wb') as f:
        f.setparams((1,2,48000,0,'NONE','not compressed'))
        f.writeframes(b'\x00\x02'*24000)
    auto={'kind':'story_generated_sound','audio_role':'sfx'}
    cue=dict(start=1,duration=.5,volume_db=-32)
    rows=[dict(start=2,end=3)]
    mixed=story_foley_gain(cue,auto,rows,path)
    assert mixed['volume_db']==-14 and cue['volume_db']==-32
    assert story_foley_gain(cue,{},rows,path)==cue
    for change in [dict(start=1.5),dict(start=2.2),dict(user_override=True),dict(volume_db=-60)]:
        manual={**cue,**change}
        assert story_foley_gain(manual,auto,rows,path)==manual


def test_heartbeat_retries_only_transport_loss_and_observes_stop():
    import requests
    from unittest.mock import Mock
    from motion_automation_worker import renew_render_lease,LeaseLost
    stopped=Mock()
    stopped.wait.return_value=False
    transient=Mock(side_effect=[requests.exceptions.SSLError('transient'),{}])
    renew_render_lease(transient,stopped)
    assert transient.call_count==2
    repeated=Mock(side_effect=[requests.exceptions.SSLError(),requests.Timeout(),{}])
    renew_render_lease(repeated,stopped)
    assert repeated.call_count==3
    offline=Mock(side_effect=requests.Timeout())
    with pytest.raises(requests.Timeout):renew_render_lease(offline,stopped)
    assert offline.call_count==5
    lost=Mock(side_effect=LeaseLost('stale'))
    with pytest.raises(LeaseLost):renew_render_lease(lost,stopped)
    assert lost.call_count==1
    stopped.wait.return_value=True
    aborted=Mock(side_effect=requests.Timeout())
    renew_render_lease(aborted,stopped)
    assert aborted.call_count==1
