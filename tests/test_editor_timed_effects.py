import json
import sys
from pathlib import Path
from unittest.mock import Mock
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
from editor_timed_effects import bind_timed_editor_plan, freeze_window, stage_overlay
from wuxia_scene_ae_job import editor_revision, revise


def pick(ident, at=.25, seconds=.5, x=.4, y=.6):
    return dict(kind='direction', id=ident, label=ident, at=at, duration_seconds=seconds, x=x, y=y, note='')


def operation(kind):
    return {'type':kind, 'center':[.5,.5], 'color':[1,.4,.1], 'radius':.16, 'intensity':.7,
            'start_seconds':.001, 'end_seconds':.2, 'reason':'선택 지점의 원화에 밝은 반사면이 보임'}


def test_overlapping_same_native_type_uses_per_choice_position_and_time(monkeypatch, tmp_path):
    monkeypatch.setattr('editor_timed_specials.stage_prepared', lambda *args: False)
    selected = [pick('local_glow', at=.1, seconds=1, x=.25), pick('glow', at=.3, seconds=.5, x=.75)]
    scene = {'number':2, 'start':3,'end':5, 'source_kind':'image', 'editor_effect_directions':selected}
    snapshot = {'editor_direction':'연출 요약', 'editor_freeform_direction':'', 'subtitles':[], 'motion':{'fps':24}}
    runner = Mock()
    runner._stage.side_effect = [{'effects':[operation('focus_glow')]} for _ in selected]
    result = editor_revision(scene, snapshot, tmp_path/'source.png', runner, 'test')
    assert runner._stage.call_count == 2
    assert [json.loads(call.args[2]['editor_direction']) for call in runner._stage.call_args_list] == selected
    assert len({call.args[0] for call in runner._stage.call_args_list}) == 2
    keys = [dict(t=t,x=.5,y=.5,scale=1,rotation=0,opacity=100) for t in (0,1)]
    original = operation('focus_glow')
    base = revise(scene,snapshot,{'scene':{'keys':keys,'effects':[original]}},
                  result,'a'*64,None,tmp_path)['scene']
    assert base['effects'] == [original]
    bind_timed_editor_plan(scene, base)
    fx = base['editor_timed_effects']
    assert [e['type'] for e in fx] == ['focus_glow','focus_glow']
    assert [e['center'] for e in fx] == [[.25,.6],[.75,.6]]
    assert [(e['start_frame'],e['end_frame']) for e in fx] == [(5,29),(14,26)]
    assert [(e['start'],e['end']) for e in fx] == [(5/48,29/48),(14/48,26/48)]


def test_legacy_selection_without_duration_is_compiled_as_before(monkeypatch):
    compiler = Mock(return_value={'effects':[operation('impact_flash')]})
    monkeypatch.setattr('wuxia_scene_ae_job.compile_editor',compiler)
    legacy = pick('impact_flash')
    del legacy['duration_seconds']
    scene = dict(start=0,end=2,editor_effect_directions=[legacy])
    result = editor_revision(scene, {'editor_freeform_direction':'기존 메모'},None,None,'id')
    assert result['effects'][0]['start_seconds'] == .001
    assert '_editor_timed_effects' not in scene
    assert compiler.call_count == 1 and not compiler.call_args.kwargs
    assert '기존 메모' in compiler.call_args.args[0]


def test_legacy_catalog_effect_is_translated_to_supported_native_operations(tmp_path):
    selected=pick('reflected_light', x=.1, y=.51)
    del selected['duration_seconds']
    scene=dict(number=1,start=0,end=12.25,editor_effect_directions=[selected])
    runner=Mock()
    runner._stage.return_value={'effects':[operation('focus_glow')]}
    revision=editor_revision(scene,{'editor_freeform_direction':'바다 내부의 약한 반사광','subtitles':[],'motion':{'fps':24}},tmp_path/'source.png',runner,'reflection')
    assert runner._stage.call_args.args[2]['selected_effect_operations']=={'reflected_light':['focus_glow','light_sweep']}
    assert revision['effects'][0]['type']=='focus_glow'


def test_thai_direction_and_face_cues_keep_their_respective_execution_paths(tmp_path):
    note = 'ให้มีแสงแฟลชสีขาวตรงกลางภาพตั้งแต่วินาทีที่ 2 ถึง 2.25'
    face = {'kind':'direction','id':'face_expression','face_expressions':[{'id':3},{'id':5}]}
    scene = {'number':17,'start':0,'end':7,'editor_effect_directions':[face]}
    snapshot = {'editor_direction':note,'editor_freeform_direction':note, 'subtitles':[], 'motion':{'fps':24},
                'editor_face_expression':{'version':2,'cues':[{'id':3},{'id':5}]}}
    runner = Mock()
    runner._stage.return_value = {'effects':[operation('impact_flash')]}
    assert editor_revision(scene, snapshot, tmp_path/'source.png', runner, 'thai')['effects']
    assert runner._stage.call_args.args[2]['editor_direction'] == note
    scene['editor_effect_directions'].append({'kind':'direction','id':'glow','label':'글로우','note':'', 'x':.5,'y':.5,'at':0})
    editor_revision(scene, snapshot, tmp_path/'source.png', runner, 'thai-with-picker')
    forwarded = runner._stage.call_args.args[2]['editor_direction']
    assert forwarded.startswith(note)
    assert [entry['id'] for entry in json.loads(forwarded.splitlines()[-1])] == ['glow']
    assert snapshot['editor_face_expression']['cues'] == [{'id':3},{'id':5}]


@pytest.mark.parametrize('ident,at,seconds,count,expected', [
    ('glow', 0, .1, None, (0,2)),
    ('glow', .5, 1.3, None, (31,62)),
    ('glow', .5, 1.34, 63, (31,63)),
    ('flashback', .95, .5, None,(50,62)),
    ('snow_transition', 0, 1, 63,(39,63)),
])
def test_window_uses_displayed_clock(ident, at, seconds, count, expected):
    w = freeze_window(pick(ident,at,seconds), 2.6, 24, count)
    assert (w['start_frame'],w['end_frame']) == expected


@pytest.mark.parametrize('at,seconds', [(1,.5),(.5,1.34),(.5,'1'),(.5,False),(.5,float('nan')),(1.1,.1)])
def test_out_of_bounds_never_silently_moves_or_truncates(at, seconds):
    with pytest.raises(ValueError):
        freeze_window(pick('glow', at, seconds), 2.6, 24)


def test_wrong_operation_cannot_stand_in_for_timed_choice():
    choice=pick('local_glow')
    with pytest.raises(ValueError, match='local_glow'):
        stage_overlay(dict(start=0,end=2), choice, freeze_window(choice,2,24), {'effects':[operation('impact_flash')]})


@pytest.mark.parametrize('ident,variant', [('object_wipe','object_wipe'),('snow_transition','snow')])
def test_scoped_compiler_and_transition_consumer_share_variants_and_end_clock(tmp_path, ident, variant):
    runner = Mock()
    runner._stage.return_value = {'transition':{'effect':variant, 'seconds':2}}
    snapshot = dict(subtitles=[],motion={'fps':24},editor_freeform_direction='',boundary={'scene':2,'asset':{'id':'next'}})
    scene = dict(number=1,start=0,end=2,editor_effect_directions=[pick(ident,at=0,seconds=.5)])
    transition = editor_revision(scene,snapshot,tmp_path/'source.png',runner,'job')['transition']
    assert transition['effect'] == variant and transition['seconds'] == .5
    assert (transition['window']['start_frame'], transition['window']['end_frame']) == (36,48)
    assert variant in runner._stage.call_args.args[3]


def test_missing_pose_or_flame_reports_what_the_renderer_needs(tmp_path, monkeypatch):
    monkeypatch.setattr('editor_timed_specials.stage_prepared', lambda *args: False)
    runner = Mock()
    snap = {'subtitles':[], 'motion':{'fps':24}, 'editor_freeform_direction':''}
    scene = dict(start=0,end=2,number=1,editor_effect_directions=[pick('fist')])
    with pytest.raises(ValueError,match='손 자세'):
        editor_revision(scene,snap,tmp_path/'preview.png',runner,'test')
    runner._stage.assert_not_called()
    scene['editor_effect_directions'] = [pick('flame_motion',x=.7,y=.7)]
    runner._stage.return_value={'torch':{'box':[.1,.1,.2,.2],'intensity':.6}}
    with pytest.raises(ValueError,match='불꽃'):
        editor_revision(scene,snap,tmp_path/'preview.png',runner,'test')
    runner._stage.return_value={'torch':{'box':[.65,.65,.75,.75],'intensity':.6,
                                         'start_seconds':0,'end_seconds':2}}
    torch = editor_revision(scene,snap,tmp_path/'preview.png',runner,'test')['torch']
    assert torch['timed_editor'] and (torch['start_seconds'],torch['end_seconds']) == (.5,1)


def test_prepared_note_reviews_freeform_against_selected_art_resource_and_frozen_clock(tmp_path):
    from PIL import Image
    from ambient_loop import digest
    image = tmp_path/'source.png'
    Image.new('RGB',(80,60),'navy').save(image)
    sha = digest(image)
    frame = dict(duration_ms=80,sha256='a'*64,gcs_bucket='b',gcs_path='x',media_url='https://example.test/x')
    loop = dict(contract='ambient_loop/v1',enabled=True,source_sha256=sha,width=80,height=60,
                role='hair',region=[.1,.2,.3,.4],protected_regions=[],start_ms=0,end_ms=480,
                repeat=True,phase_ms=0,frames=[frame,{**frame,'sha256':'b'*64}])
    choice={**pick('hair_wind',.25,.5,x=.2,y=.3), 'note':'기존 머리카락 바람은 살리고 지속시간만 늘려줘'}
    scene=dict(number=3,start=0,end=2,source_kind='image',source={'metadata':{'sha256':sha}},
               editor_effect_directions=[choice],ambient_loops=[loop])
    snapshot={'editor_freeform_direction':'','motion':{'fps':24},'subtitles':[]}
    runner=Mock()
    runner._stage.return_value={'decision':'compatible','reason':'기존 머리카락 움직임을 유지하고 시간만 변경합니다.',
                                'required_changes':[],'requested_display_text':None}
    editor_revision(scene,snapshot,image,runner,'fixture',resource_media=(image,tmp_path,None,lambda:None))
    ctx=runner._stage.call_args.args[2]
    assert ctx['source_sha256']==sha and ctx['_local_image_paths']==[str(image.resolve())]
    assert ctx['registered_resource']['role']=='hair' and ctx['registered_resource']['frames'][1]['sha256']=='b'*64
    assert ctx['request']['note']==choice['note'] and ctx['frame_window']==loop['_editor_window']
    assert (ctx['frame_window']['start_frame'],ctx['frame_window']['end_frame'])==(12,24)
    runner.reset_mock()
    choice['note']='지속시간만 변경'
    editor_revision(scene,snapshot,image,runner,'known')
    runner._stage.assert_not_called()
    choice['note']='머리카락을 파랗게 바꿔줘'
    runner._stage.return_value={'decision':'change_required','reason':'표시 구간 외에 색상 변경을 요청했습니다.',
                                'required_changes':['색상 변경'],'requested_display_text':None}
    with pytest.raises(ValueError,match='색상 변경'):
        editor_revision(scene,snapshot,image,runner,'change')


def test_timed_lettering_cannot_accept_a_different_requested_phrase(tmp_path):
    from PIL import Image
    image=tmp_path/'scene.png'
    Image.new('RGB',(80,60)).save(image)
    runner=Mock()
    runner._stage.return_value={'decision':'compatible','required_changes':[],'requested_display_text':'우르르',
                                'reason':'같은 글자로 판단했습니다.'}
    chosen={**pick('action_typography'), 'note':'문구를 우르르로 고쳐줘'}
    scene=dict(number=4,start=0,end=2,source_kind='image',editor_effect_directions=[chosen])
    appearance = dict(preset='impact', color='#feb523', gradient={'endColor':'#ee3241','direction':'vertical'},
                      outline={'enabled':True,'color':'#111111','width':8})
    snap=dict(editor_freeform_direction='',subtitles=[],motion={'fps':24},
              editor_typography={'items':[dict(text='쿵',x=.3,y=.3,**appearance)]})
    with pytest.raises(ValueError,match='세부 지시'):
        editor_revision(scene,snap,image,runner,'changed-word')
    resource = runner._stage.call_args.args[2]['registered_resource']
    assert resource['text']=='쿵'
    assert {key: resource[key] for key in appearance} == appearance
