import copy
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
from editor_timed_prepared import bind_script_lettering, prepared_loop_clock, stage_prepared


SHA = 'a' * 64
WINDOW = {'start_frame':4, 'end_frame':8, 'fps':24}


def fixture():
    samples = [dict(state='a', at=n/24, mouths=[], ambient=[], graphics=[]) for n in range(24)]
    state = {'asset_id':'a', 'sha256':SHA, 'dialogue_mouths':[], 'ambient_loops':[]}
    return {'number':1, 'start':0, 'end':1, 'source_kind':'image',
            'wuxia_timeline':{'states':[state], 'samples':samples, 'graphics':{}},
            'source':{'metadata':{'sha256':SHA}}}, state, samples


def choice(kind):
    return {'id':kind,'label':kind,'x':.2,'y':.3}


def loop(role='hair'):
    frame = dict(duration_ms=80,sha256='b'*64,gcs_bucket='b',gcs_path='x',media_url='https://example.test/x')
    return dict(contract='ambient_loop/v1',enabled=True,source_sha256=SHA,width=160,height=90,
                role=role,region=[.1,.2,.3,.4],protected_regions=[],start_ms=200,end_ms=440,
                repeat=True,phase_ms=0,frames=[frame,{**frame,'sha256':'c'*64}])


def test_frozen_mouth_gates_selected_speaker_without_retiming_other_poses():
    scene,state,samples = fixture()
    mouth = dict(contract='wuxia_dialogue_mouth/v1',enabled=True,speaker='A',source_sha256=SHA,
                 audio_asset_id='voice',audio_sha256=SHA,face_box=[.1,.1,.4,.6])
    state['dialogue_mouths'] = [mouth,{**mouth,'speaker':'B','face_box':[.6,.1,.9,.6]}]
    for i,sample in enumerate(samples):
        sample['mouths'] = [{'mouth':0,'pose':'half' if i%2 else 'open'},{'mouth':1,'pose':'open'}]
    old = copy.deepcopy(samples)
    snapshot = {'audio':{'id':'voice','metadata':{'sha256':SHA}}}
    assert stage_prepared(scene,snapshot,choice('lip_sync'),WINDOW)
    for i,sample in enumerate(samples):
        assert sample['mouths'] == (old[i]['mouths'] if 4 <= i < 8 else [old[i]['mouths'][1]])
    with pytest.raises(ValueError,match='녹음'):
        stage_prepared(scene,{'audio':{'id':'different'}},choice('lip_sync'),WINDOW)
    assert not stage_prepared(scene,snapshot,choice('lip_sync'),{**WINDOW,'start_frame':10,'end_frame':14})


def test_native_and_flat_patch_sampling_share_window_and_preserve_other_layers():
    scene,state,samples = fixture()
    hair,cloth = loop(),loop('cloth')
    state['ambient_loops'] = [hair,cloth]
    for sample in samples:
        sample['ambient'] = [{'loop':0,'frame':1},{'loop':1,'frame':0}]
    assert stage_prepared(scene,{},choice('hair_wind'),WINDOW)
    frame_index = prepared_loop_clock(hair,WINDOW)
    for i,sample in enumerate(samples):
        expected = frame_index(i)
        assert [a['frame'] for a in sample['ambient'] if a['loop']==0] == ([] if expected is None else [expected])
        assert {'loop':1,'frame':0} in sample['ambient']
    scene.pop('wuxia_timeline')
    scene['ambient_loops'] = [hair,cloth]
    assert stage_prepared(scene,{},choice('cloth_wind'),WINDOW)
    assert cloth['_editor_window'] == WINDOW
    assert not stage_prepared(scene,{},choice('leaf_motion'),WINDOW)
    hair['source_sha256'] = 'd'*64
    with pytest.raises(ValueError,match='원화'):
        stage_prepared(scene,{},choice('hair_wind'),WINDOW)


def test_prepared_popup_retimes_its_full_one_shot_and_never_crosses_state_or_footage():
    scene,state,samples = fixture()
    popup = {**loop('environment'),'repeat':False, 'popup_cut':{
        'contract':'wuxia_popup_plan/v1','source_reviewed':True,'exit':'left'}}
    state['ambient_loops'] = [popup]
    assert stage_prepared(scene,{},choice('popup_exit'),WINDOW)
    assert samples[4]['ambient'][0]['frame'] == 0 and samples[7]['ambient'][0]['frame'] == 1
    samples[5]['video'] = {'asset_id':'clip'}
    assert not stage_prepared(scene,{},choice('popup_closeup'),WINDOW)
    samples[5].pop('video')
    samples[5]['state'] = 'other'
    assert not stage_prepared(scene,{},choice('popup_closeup'),WINDOW)


def test_graphics_and_manual_text_bind_only_the_target():
    scene,state,samples = fixture()
    g = {'state_asset_id':'a','kind':'sfx','text':'clink','layout':{'center':[.2,.3],'size':[.1,.1]}}
    timeline = scene['wuxia_timeline']
    timeline['graphics'] = {'0':g,'1':{**g,'kind':'diegetic_system'}}
    for sample in samples:
        sample['graphics'] = [{'id':'0','opacity':1},{'id':'1','opacity':1}]
    assert stage_prepared(scene,{},choice('world_text'),WINDOW)
    assert not any(p['id']=='1' for p in samples[8]['graphics'])
    assert next(p for p in samples[5]['graphics'] if p['id']=='1')['opacity'] == 1
    assert samples[0]['graphics'] == [{'id':'0','opacity':1}]
    assert not stage_prepared(scene,{},choice('thought_bubble'),WINDOW)
    timeline['graphics'] = {}
    manual = {'x':.2,'y':.3,'text':'clang','paths':['original']}
    caption = {'kind':'point_caption','x':.2,'y':.3,'text':'read me','start':1,'duration':2}
    assert not stage_prepared(scene,{'editor_typography':{'items':[caption]}},choice('action_typography'),WINDOW)
    assert stage_prepared(scene,{'editor_typography':{'items':[caption,manual]}},choice('action_typography'),WINDOW)
    assert (caption['start'],caption['duration']) == (1,2)
    assert manual['start'] == 4/24 and manual['duration'] == 4/24 and manual['paths'] == ['original']
    with pytest.raises(ValueError,match='세부 지시'):
        stage_prepared(scene,{'editor_typography':{'items':[manual]}},{**choice('action_typography'),'note':'replace with red lightning'},WINDOW)
    assert stage_prepared(scene,{'editor_typography':{'items':[manual]}},{**choice('action_typography'),'note':'clang'},WINDOW)


def test_script_lettering_requires_original_source_validation_and_video_exposure():
    scene,state,samples = fixture()
    scene['script_worker_directions'] = {'ae_typography_instruction':{'text':'clang','source_sha256':SHA,
        'anchor':{'resolved':True},'layout':{'proposal_only':False,'x':.2,'y':.3,'width':.1,'height':.1}}}
    assert stage_prepared(scene,{},choice('action_typography'),WINDOW)
    with pytest.raises(ValueError,match='원화'):
        bind_script_lettering(scene,{})
    runtime = {'anchor':0,'length':.1}
    scene['source_kind'] = 'video'
    with pytest.raises(ValueError,match='영상'):
        bind_script_lettering(scene,{'script_ae_typography_runtime':runtime})
    scene['source_kind'] = 'image'
    bind_script_lettering(scene,{'script_ae_typography_runtime':runtime})
    assert runtime == {'anchor':4/24,'length':4/24}


def test_panel_binds_only_if_geometry_and_bounce_are_reviewed_and_other_tracks_survive():
    scene,state,samples = fixture()
    timeline = scene['wuxia_timeline']
    timeline.update(contract='wuxia_native_timeline/v6',cinematic_plan={'panel':True,'bounce':True},
                    cinematic_states={'a':{'panel':{'rect':[.1,.1,.2,.2]}}})
    state['cinematic_review'] = {'passed':True,'panel_allowed':True,'source_sha256':SHA}
    for sample in samples:
        sample['cinematic'] = {'panel_opacity':1,'panel_scale':1,'vignette_opacity':.17}
    assert stage_prepared(scene,{},choice('panel_bounce'),WINDOW)
    assert all(s['cinematic']['vignette_opacity']==.17 for s in samples)
    assert samples[5]['cinematic']['panel_opacity'] > 0 and samples[5]['cinematic']['panel_scale'] != 1
    assert samples[8]['cinematic']['panel_opacity'] == 0
    with pytest.raises(ValueError,match='서로 다릅니다'):
        stage_prepared(scene,{},choice('info_panel'),{**WINDOW,'end_frame':10})
    state['cinematic_review']['source_sha256'] = 'old'
    assert not stage_prepared(scene,{},choice('info_panel'),WINDOW)


def test_unlabelled_patch_requires_visual_identification_of_actual_state_and_preserves_other_patches(tmp_path):
    from PIL import Image,ImageDraw
    from ambient_loop import digest
    from editor_timed_prepared import stage_reviewed_patch
    from unittest.mock import Mock
    source = tmp_path/'current-state.png'
    other = tmp_path/'another-state.png'
    poster = Image.new('RGB',(160,90),'lightgray')
    draw = ImageDraw.Draw(poster)
    draw.ellipse((20,20,43,32),fill='white',outline='black')
    draw.ellipse((29,23,34,29),fill='black')
    poster.save(source)
    Image.new('RGB',poster.size,'navy').save(other)
    states = [source]
    patches = []
    for number in range(2):
        patch = Image.new('RGBA',poster.size)
        if number:
            ImageDraw.Draw(patch).rectangle((20,20,43,32),fill='lightgray')
            ImageDraw.Draw(patch).line((21,27,42,27),fill='black',width=2)
        file = tmp_path/f'patch-{number}.png'
        patch.save(file)
        states.append(file)
        patches.append(dict(duration_ms=50,sha256=digest(file),media_url='https://example.test/patch',
                            gcs_path=file.name,gcs_bucket='test'))
    scene,state,samples = fixture()
    state.update(sha256=digest(source),gcs_bucket='test',gcs_path=source.name)
    env = {**loop('environment'),'frames':patches,'source_sha256':state['sha256']}
    state['ambient_loops'] = [env,loop('cloth')]
    for sample in samples: sample['ambient'] = [{'loop':1,'frame':0}]
    selected = {**choice('eye_blink'),'note':'the visible left eye closes'}
    def download(asset,name):
        return next(file for file in states if digest(file)==asset['metadata']['sha256'])
    result = {'decision':'matched','candidate':0,'note_satisfied':True,
              'observed_target':'left eye','observed_change':'open eye becomes one closed line'}
    runner = Mock()
    def review(key,stage,ctx,task):
        assert stage=='scene_ae_editor' and ctx['request']['note']==selected['note']
        assert ctx['source_sha256']==digest(source)
        paths = [Path(p) for p in ctx['_local_image_paths']]
        assert len(paths)==2 and all(p.is_file() for p in paths)
        with Image.open(paths[0]) as image: assert image.getpixel((0,0))==(211,211,211)
        with Image.open(paths[1]) as image: assert image.width==720
        return result
    runner._stage.side_effect = review
    resource = (other,tmp_path/'work',download,lambda:None)
    assert stage_reviewed_patch(scene,{},selected,WINDOW,runner,'test',resource)
    receipt = scene['_editor_patch_reviews']['eye_blink']
    assert receipt['source_sha256']==digest(source) and receipt['pose_order']==[1,2]
    assert len(receipt['frame_sha256'])==2 and len(receipt['sheet_sha256'])==64
    assert all({'loop':1,'frame':0} in sample['ambient'] for sample in samples)
    assert [i for i,s in enumerate(samples) if any(a['loop']==0 for a in s['ambient'])]==list(range(4,8))
    before = copy.deepcopy(scene)
    result['decision']='missing'
    with pytest.raises(ValueError,match='식별'):
        stage_reviewed_patch(scene,{},selected,WINDOW,runner,'test',resource)
    assert scene==before
    result['decision']='matched'
    result['note_satisfied']=False
    with pytest.raises(ValueError,match='식별'):
        stage_reviewed_patch(scene,{},selected,WINDOW,runner,'test',resource)
    count=runner._stage.call_count
    assert not stage_reviewed_patch(scene,{},dict(selected,x=.9),WINDOW,runner,'test',resource)
    assert runner._stage.call_count==count
    env['frames'][1]['sha256']='9'*64
    with pytest.raises((StopIteration,ValueError)):
        stage_reviewed_patch(scene,{},selected,WINDOW,runner,'test',resource)
    assert runner._stage.call_count==count
