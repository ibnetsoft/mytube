import copy,json,sys
from pathlib import Path
import pytest
from PIL import Image,ImageDraw
sys.path[:0]=[str(Path(__file__).resolve().parents[1]),str(Path(__file__).resolve().parents[1]/'worker')]
from test_video_toon import fixture
import video_toon_preparation as prep

def test_silent_scene_uses_scene_clock_only(tmp_path):
    source,plan,_=inputs(tmp_path)
    source.update(rows=[],scene_duration_seconds=7,scene_action='Postmark contact and release')
    plan['cues'][1]['hidden']=True
    for cue,offset in zip(plan['cues'],(1.25,1.75)):
        cue.update(subtitle_index=None,phase='scene_start',offset_seconds=offset)
    prep.validate_plan(plan,source)
    for invalid in (dict(phase='start',subtitle_index=0),dict(subtitle_index=0),dict(offset_seconds=-.1),
                    dict(offset_seconds=7),dict(offset_seconds=float('nan')),dict(offset_seconds=1.75),dict(hidden=True)):
        bad=copy.deepcopy(plan)
        bad['cues'][0].update(invalid)
        with pytest.raises(prep.NeedsRepair):prep.validate_plan(bad,source)

def inputs(tmp):
    snap,scene,paths,voice=fixture(tmp/'input')
    frozen=scene['video_toon']
    source=dict(contract=prep.CONTRACT,project_id='test-only',expected_updated_at='v1',scene=frozen['scene'],assets=frozen['assets'],rows=[dict(r,index=i) for i,r in enumerate(snap['subtitles'])],scene_context={'scene_text':'Synthetic source and voice fixture only'},neighbors=[],direction='Only a source-bound listener reaction')
    plan=dict(status='ready',states=[dict(key='listen',actor_id='actor-a',source_pose_id='base',view='front',expression='listening',change='Technical eyes look left',reason='Listener response, no travel',edit_bounds=[.39,.14,.61,.24],mouth_bounds=None,blink_bounds=None,mouth_reason='Silent listening pose returns before speaking')],cues=[dict(actor_id='actor-a',state_key='listen',subtitle_index=0,phase='end',offset_seconds=.17,reason='After completed signal'),dict(actor_id='actor-a',pose_asset_id='base',subtitle_index=2,phase='start',offset_seconds=0,reason='Return to speaking state')])
    return source,plan,paths

class Generator:
    calls=[]
    def generate(self,**kw):
        self.calls.append(kw);p=Path(kw['work_dir'])/'candidate.png';p.parent.mkdir(parents=True,exist_ok=True)
        im=Image.open(kw['reference']).convert('RGBA');ImageDraw.Draw(im).line((270,120,290,115),fill='#172b45',width=4);im.save(p);return p

class Runner:
    def __init__(self,plan,reject=False):self.plan=plan;self.reject=reject;self.reviews=[]
    def _stage(self,job,name,ctx,task):
        if name=='video_toon_acting_plan':return copy.deepcopy(self.plan)
        self.reviews.append(ctx)
        return dict(passed=not self.reject,critical_issues=['Actual test defect'] if self.reject else [],observations='Synthetic PNG pose, eyes and clean registered alpha inspected; no production anatomy claim',checks={k:not self.reject for k in ('identity','anatomy','registration','alpha','prop_continuity','story_fit','patches')})

def test_new_pixels_are_reviewed_then_registered_and_bound_to_end_not_speech_start(tmp_path):
    source,plan,paths=inputs(tmp_path);records=[];runner=Runner(plan)
    result=prep.prepare(source,tmp_path/'work',runner,Generator(),lambda a,p:p.write_bytes(paths[a['id']].read_bytes()),lambda m,p:(records.append((m,p)) or 'new-reviewed-pose'))
    assert result['status']=='prepared' and result['asset_ids']==['new-reviewed-pose']
    new=next(c for c in result['scene']['actors'][0]['cues'] if c.get('phase')=='end')
    assert new['offset_seconds']==.17 and new['pose_asset_id']=='new-reviewed-pose'
    assert source['scene']['actors'][0]['cues'][0].get('phase') is None
    assert records[0][0]['review']['passed'] and len(runner.reviews)==1
    for p in runner.reviews[0]['_local_image_paths']:assert Path(p).is_file()
    before=Image.open(runner.reviews[0]['_local_image_paths'][0]);after=Image.open(records[0][1]);assert before.crop((0,260,640,720)).tobytes()==after.crop((0,260,640,720)).tobytes()

@pytest.mark.parametrize('change',[lambda p:p['states'][0].update(source_pose_id='foreign'),lambda p:p['states'][0].update(edit_bounds=[0,0,2,1]),lambda p:p['cues'][0].update(subtitle_index=90),lambda p:p['cues'][0].update(offset_seconds=float('nan'))])
def test_invalid_plan_is_rejected_before_any_generation(tmp_path,change):
    source,plan,paths=inputs(tmp_path);change(plan);gen=Generator();gen.calls=[]
    with pytest.raises(prep.NeedsRepair):prep.prepare(source,tmp_path/'work',Runner(plan),gen,lambda a,p:p.write_bytes(paths[a['id']].read_bytes()),lambda m,p:pytest.fail('Must not publish'))
    assert not gen.calls

def test_failed_pixel_review_retains_candidates_and_never_publishes(tmp_path):
    source,plan,paths=inputs(tmp_path);gen=Generator();gen.calls=[]
    with pytest.raises(prep.NeedsRepair,match='검수'):prep.prepare(source,tmp_path/'work',Runner(plan,True),gen,lambda a,p:p.write_bytes(paths[a['id']].read_bytes()),lambda m,p:pytest.fail('Unreviewed state cannot be published'))
    assert len(gen.calls)==2 and 'ACTUAL previous-candidate defects' in gen.calls[-1]['prompt']
    assert len(list((tmp_path/'work/listen').rglob('review.json')))==2

def test_cancel_after_generation_keeps_candidate_but_does_not_register(tmp_path):
    source,plan,paths=inputs(tmp_path);gen=Generator();gen.calls=[]
    def current():
        if gen.calls:raise RuntimeError('Canceled')
    with pytest.raises(RuntimeError,match='Canceled'):prep.prepare(source,tmp_path/'work',Runner(plan),gen,lambda a,p:p.write_bytes(paths[a['id']].read_bytes()),lambda m,p:pytest.fail('Canceled'),current)

def test_not_required_is_explicit_and_never_claims_generated_art(tmp_path):
    source,plan,paths=inputs(tmp_path)
    result=prep.prepare(source,tmp_path/'work',Runner(dict(status='unchanged',reason='Actual fixed source suffices for this technical test')),Generator(),lambda a,p:p.write_bytes(paths[a['id']].read_bytes()),lambda m,p:pytest.fail('No generation'))
    assert result['status']=='not_required' and result['asset_ids']==[]

def test_flat_palette_normalization_preserves_alpha_and_does_not_invent_geometry_or_flatten_shaded_sources():
    base=Image.new('RGBA',(32,32));ImageDraw.Draw(base).rectangle((5,5,27,27),fill='#f5d6bc')
    candidate=base.copy();ImageDraw.Draw(candidate).rectangle((8,8,24,24),fill='#eed0b7')
    normalized,receipt=prep.preserve_flat_palette(candidate,base)
    assert normalized.getpixel((10,10))==(245,214,188,255)
    assert normalized.getchannel('A').tobytes()==candidate.getchannel('A').tobytes()
    assert receipt['alpha_preserved'] and receipt['contract']=='actual_source_flat_palette/v1'
    shaded=base.copy()
    for x in range(32):ImageDraw.Draw(shaded).point((x,15),fill=(x,100,150,255))
    unchanged,receipt=prep.preserve_flat_palette(candidate,shaded);assert unchanged is candidate and receipt is None

def test_fixed_silhouette_pins_only_actual_source_alpha_and_rim_while_retaining_new_interior_art():
    base=Image.new('RGBA',(64,64));ImageDraw.Draw(base).ellipse((10,10,54,54),fill='#f5d6bc',outline='#172b45',width=2)
    candidate=Image.new('RGBA',(64,64),'#172b45');ImageDraw.Draw(candidate).ellipse((28,28,34,34),fill='#713e49')
    registered,evidence=prep.register_state(candidate,base,[0,0,1,1],True)
    assert registered.getchannel('A').tobytes()==base.getchannel('A').tobytes()
    assert registered.getpixel((32,10))==base.getpixel((32,10))
    assert registered.getpixel((31,31))==candidate.getpixel((31,31))
    assert registered.getpixel((0,0))==(0,0,0,0)
    assert evidence['source_alpha_preserved']

def test_gaze_only_state_reuses_actual_approved_closed_mouth_instead_of_generated_mouth_drift(tmp_path):
    source,plan,paths=inputs(tmp_path);state=plan['states'][0];state.update(silhouette='fixed',preserve_mouth=True,edit_bounds=[.3,.03,.7,.36])
    class DriftingMouth(Generator):
        def generate(self,**kw):
            p=super().generate(**kw);im=Image.open(p).convert('RGBA');d=ImageDraw.Draw(im);d.rectangle((260,170,350,215),fill='#f5d6bc');d.line((270,190,295,190),fill='#713e49',width=4);im.save(p);return p
    registered=[];result=prep.prepare(source,tmp_path/'work',Runner(plan),DriftingMouth(),lambda a,p:p.write_bytes(paths[a['id']].read_bytes()),lambda m,p:(registered.append(p) or 'verified'))
    actual=Image.open(registered[0]);original=Image.open(tmp_path/'work/sources/complete-base.png')
    assert actual.crop((0,170,640,216)).tobytes()==original.crop((0,170,640,216)).tobytes()
    assert result['asset_ids']==['verified']
