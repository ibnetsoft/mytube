import copy
import hashlib
import sys
import wave
from pathlib import Path
import pytest
from PIL import Image,ImageDraw
sys.path[:0]=[str(Path(__file__).resolve().parents[1]),str(Path(__file__).resolve().parents[1]/'worker')]
import video_toon as toon


def fixture(directory):
    directory=Path(directory);directory.mkdir(parents=True,exist_ok=True)
    assets=[];paths={};w,h=640,720
    def store(id,role,im,**extra):
        path=directory/(id+'.png');im.save(path);sha=hashlib.sha256(path.read_bytes()).hexdigest();paths[id]=path
        assets.append(dict(id=id,role=role,character='서연',expression='neutral',view='front',width=w,height=h,has_transparency=role!='background',gcs_bucket='fixture',gcs_path=id,sha256=sha,review=dict(sha256=sha,passed=True,observations='Technical fixture pixels and alpha; not production artwork approval'),**extra))
    bg=Image.new('RGBA',(w,h),'#b5c8df');d=ImageDraw.Draw(bg)
    for x in range(0,w,80):d.line((x,0,x,h),fill='#8ca6c4',width=2)
    store('bg','background',bg)
    for id,color in [('base','#365f99'),('happy','#365f99')]:
        im=Image.new('RGBA',(w,h));d=ImageDraw.Draw(im);d.rectangle((235,260,405,650),fill=color);d.ellipse((220,50,420,250),fill='#f5d6bc',outline='#172b45',width=5);d.ellipse((270,130,290,150),fill='#172b45');d.ellipse((350,130,370,150),fill='#172b45')
        if id=='happy':d.arc((270,100,290,125),180,360,fill='#172b45',width=5);d.arc((350,100,370,125),180,360,fill='#172b45',width=5)
        store(id,'pose',im)
        for role,box in [('mouth_closed',(302,188,338,192)),('mouth_half',(300,180,340,200)),('mouth_open',(295,173,345,208)),('blink',(260,120,380,160))]:
            patch=Image.new('RGBA',(w,h));p=ImageDraw.Draw(patch)
            if role=='blink':p.rectangle(box,fill='#f5d6bc');p.line((270,140,290,140),fill='#172b45',width=4);p.line((350,140,370,140),fill='#172b45',width=4)
            else:p.rectangle((290,170,350,215),fill='#f5d6bc');p.ellipse(box,fill='#713e49')
            store(id+'-'+role,role,patch,pose_asset_id=id)
    part=Image.new('RGBA',(w,h));d=ImageDraw.Draw(part);d.rounded_rectangle((400,300,530,340),radius=16,fill='#365f99');d.ellipse((510,295,555,340),fill='#f5d6bc');store('arm','part',part,pose_asset_id='base',clean_underlay=True,pivot=[400/w,320/h]);store('happy-arm','part',part,pose_asset_id='happy',clean_underlay=True,pivot=[400/w,320/h])
    rows=[dict(scene_number=1,text='검증 신호 A',dialogue_speaker='서연',dialogue_kind='dialogue',start=.25,end=1.7),dict(scene_number=1,text='검증 신호 B',dialogue_speaker='민준',dialogue_kind='dialogue',start=1.87,end=3.8),dict(scene_number=1,text='검증 신호 C',dialogue_speaker='서연',dialogue_kind='dialogue',start=3.97,end=5.4)]
    lines=[dict(index=i,start=r['start'],end=r['end'],speaker=r['dialogue_speaker'],text=r['text'],kind='dialogue') for i,r in enumerate(rows)]
    scene=dict(kind='stage',title='기술 검증',background_asset_id='bg',actors=[dict(id='actor-a',speaker='서연',pose_asset_id='base',rect=[.15,.05,.5,.8],cues=[dict(subtitle_index=0,pose_asset_id='base',gesture_asset_id='arm'),dict(subtitle_index=2,pose_asset_id='happy')])],messages=[])
    frozen=dict(contract=toon.CONTRACT,scene=scene,assets=assets,lines=lines,duration=6)
    snapshot=dict(motion=dict(aspect='16:9',production_method='ae',fps=24,automation=dict(mode='ae_only')),subtitles=rows)
    scene=dict(number=1,start=0,end=6,source_kind='image',video_toon=frozen)
    snapshot['scenes']=[scene]
    import numpy as np
    rate=16000;pcm=np.zeros(6*rate,dtype=np.float32)
    for r in rows:
        start,end=round(r['start']*rate),round(r['end']*rate);x=np.arange(end-start)/rate;pcm[start:end]=.13*np.sin(2*np.pi*220*x)
    voice=directory/'voice.wav'
    with wave.open(str(voice),'wb') as f:f.setnchannels(1);f.setsampwidth(2);f.setframerate(rate);f.writeframes((pcm*32767).astype('<i2').tobytes())
    return snapshot,scene,paths,voice


def test_worker_rejects_changed_words_speakers_assets_and_unclean_parts(tmp_path):
    snap,scene,_,_=fixture(tmp_path)
    toon.validate(scene,snap)
    for mutate in [lambda s:s['video_toon']['lines'][0].update(text='changed'),lambda s:s['video_toon']['assets'][0]['review'].update(sha256='b'*64),lambda s:s['video_toon']['assets'][-1].update(clean_underlay=False),lambda s:s['video_toon']['scene']['actors'][0].update(rect=[.8,0,.5,1])]:
        bad=copy.deepcopy(scene);mutate(bad)
        with pytest.raises(ValueError):toon.validate(bad,snap)


def test_source_decoding_and_audio_clock_create_only_approximate_amplitude_keys(tmp_path):
    snap,scene,paths,voice=fixture(tmp_path/'inputs')
    def download(a,p):p.write_bytes(paths[a['id']].read_bytes())
    runtime=toon.prepare(scene,snap,tmp_path/'runtime',lambda:None,download,voice)
    assert len(runtime['samples'])==144
    assert runtime['samples'][0]['level']==0
    assert runtime['samples'][12]['level']==2
    assert voice.read_bytes()==paths['bg'].with_name('voice.wav').read_bytes()
    paths['bg'].write_bytes(b'corrupt')
    with pytest.raises((ValueError,OSError),match='pixels changed'):
        toon.prepare(scene,snap,tmp_path/'new-runtime',lambda:None,download,voice)


def test_native_execution_cannot_be_skipped_as_a_still_or_accept_old_cache(tmp_path):
    from uploaded_video_passthrough import eligible
    from motion_automation_worker import renderer_cache_is_current
    from wuxia_worker_contract import claim_acknowledgement
    snap,scene,_,_=fixture(tmp_path)
    assert not eligible(scene,{'scene':{}})
    assert not renderer_cache_is_current(snap,{'number':1})
    ack=claim_acknowledgement(snap,{'required_worker_contract':toon.CONTRACT},'lease')
    assert ack['worker_contract_ack']==dict(contract=toon.CONTRACT,lease_token='lease')


def test_jsx_executes_actual_isolated_layers_and_holds_expression_and_mouth_keys(tmp_path):
    snap,scene,paths,voice=fixture(tmp_path/'in')
    runtime=toon.prepare(scene,snap,tmp_path/'runtime',lambda:None,lambda a,p:p.write_bytes(paths[a['id']].read_bytes()),voice)
    from ae_flat_scene import prepare,write_jsx
    direction=dict(fit='contain',keys=[dict(t=t,x=.5,y=.5,scale=1,rotation=0,opacity=100) for t in (0,1)],effects=[])
    prepared=toon.bind_prepared(prepare(paths['bg'],scene,snap['motion'],direction),runtime)
    jsx=tmp_path/'scene.jsx';write_jsx(prepared['plan'],prepared['layers'],tmp_path/'scene.aep',tmp_path/'native.avi',jsx,6,24)
    code=jsx.read_text(encoding='utf-8')
    assert 'toon_actor_' in code and 'KeyframeInterpolationType.HOLD' in code
    assert 'Small gesture requires' not in code  # Runtime validation happens before Adobe execution.
    assert 'video_toon_runtime' in code and 'timeRemap' not in code


def test_review_receives_actual_character_sources_and_frozen_cues_not_only_the_background(tmp_path,monkeypatch):
    snap,scene,paths,voice=fixture(tmp_path/'inputs')
    runtime=toon.prepare(scene,snap,tmp_path/'runtime',lambda:None,lambda a,p:p.write_bytes(paths[a['id']].read_bytes()),voice)
    scene['_video_toon_reference_files']={a['sha256']:a['file'] for a in runtime['assets']}
    ctx=dict(_local_image_paths=[],image_labels=[],required_checks=['visual_quality'])
    toon.attach_review_sources(ctx,scene,tmp_path/'review',lambda:None)
    assert len(ctx['_local_image_paths'])==len(scene['video_toon']['assets'])
    assert any('pose' in label for label in ctx['image_labels'])
    assert any('mouth_open' in label for label in ctx['image_labels'])
    assert ctx['video_toon']['scene']['actors'][0]['cues']==scene['video_toon']['scene']['actors'][0]['cues']
    blink=ctx['video_toon']['execution_clock']['blink']
    assert blink['frame_ranges']==[[90,93]]
    assert 'base' in blink['poses']
    assert 'video_toon_source_identity' in ctx['required_checks']
    assert ctx['video_toon_review_contract']==toon.REVIEW_CONTRACT
    times=toon.review_times(scene,24)
    assert .49 in times  # Actual 4-degree gesture peak, not only the scene midpoint.
    assert 3.79 in times
    assert (.25+1.7)/2 in times
    assert all(0<=t<6 for t in times)
    toon.review_scope(ctx,[.49,.975],sorted(times))
    assert ctx['video_toon_sample_scope']['actual_times']==[.49,.975]
    final=dict(_local_image_paths=[],required_checks=['captions'])
    toon.attach_review_sources(final,scene,tmp_path/'final-review',lambda:None,acting_clock=False)
    assert 'video_toon_acting_clock' not in final['required_checks']
    assert 'video_toon_isolation' in final['required_checks']


def test_positive_review_with_extra_ids_is_actually_reinspected_not_silently_filtered():
    class Runner:
        calls=[]
        def _stage(self,job,name,ctx,task):
            self.calls.append(ctx)
            return dict(passed=True,critical_issues=[],checks=[dict(id='captions',passed=True,evidence='Actual supplied caption pixels')])
    runner=Runner();ctx=dict(required_checks=['captions'],_local_image_paths=['actual-final.png'])
    response=dict(passed=True,critical_issues=[],checks=[dict(id=k,passed=True,evidence='Actual evidence') for k in ('captions','extra')])
    actual=toon.retry_review_shape(runner,'job','final',ctx,response)
    assert len(runner.calls)==1 and runner.calls[0]['_local_image_paths']==ctx['_local_image_paths']
    assert runner.calls[0]['previous_schema_response']==response and len(response['checks'])==2
    assert len(actual['checks'])==1
    assert toon.retry_review_shape(runner,'job','final',ctx,actual) is actual
    response['passed']=False
    assert toon.retry_review_shape(runner,'job','final',ctx,response) is response
    assert len(runner.calls)==1


def test_end_and_delayed_reactions_require_updated_worker_and_actual_before_after_frames(tmp_path):
    snap,scene,paths,voice=fixture(tmp_path/'in');f=scene['video_toon'];f['contract']=toon.ACTING_CONTRACT;f['fps']=24
    f['scene']['actors'][0]['cues']=[dict(subtitle_index=0,pose_asset_id='happy',phase='end',offset_seconds=.17),dict(subtitle_index=2,pose_asset_id='base',phase='start')]
    from wuxia_worker_contract import claim_acknowledgement
    with pytest.raises(ValueError,match='updated'):claim_acknowledgement(snap,dict(required_worker_contract=toon.CONTRACT),'lease')
    assert claim_acknowledgement(snap,dict(required_worker_contract=toon.ACTING_CONTRACT),'lease')['worker_contract_ack']['contract']==toon.ACTING_CONTRACT
    runtime=toon.prepare(scene,snap,tmp_path/'runtime',lambda:None,lambda a,p:p.write_bytes(paths[a['id']].read_bytes()),voice)
    cue=runtime['scene']['actors'][0]['cues'][0]
    assert cue['at_seconds']==45/24
    times=toon.review_times(scene,24);assert 45/24 in times and 44/24 in times and 46/24 in times
    assert voice.read_bytes()==paths['bg'].with_name('voice.wav').read_bytes()


def test_silent_pose_switch_prepares_and_reviews_real_scene_frames(tmp_path):
    snap,scene,paths,voice=fixture(tmp_path)
    f=scene['video_toon']
    snap['subtitles']=[]
    f.update(lines=[],contract=toon.ACTING_CONTRACT,fps=24)
    actor=f['scene']['actors'][0]
    actor['cues']=[dict(phase='scene_start',subtitle_index=None,offset_seconds=t,pose_asset_id=p)
                   for t,p in [(1.25,'happy'),(1.75,'base')]]
    runtime=toon.prepare(scene,snap,tmp_path/'runtime',lambda:None,lambda a,p:p.write_bytes(paths[a['id']].read_bytes()),voice)
    assert [x['at_seconds'] for x in runtime['scene']['actors'][0]['cues']]==[30/24,42/24]
    times=toon.review_times(scene,24)
    assert all(i/24 in times for i in (29,30,31,41,42,43))
    actor['cues'][1]['hidden']=True
    hidden=toon.prepare(scene,snap,tmp_path/'runtime',lambda:None,lambda a,p:p.write_bytes(paths[a['id']].read_bytes()),voice)
    assert hidden['scene']['actors'][0]['cues'][1]['hidden'] is True
    actor['cues'][1]['hidden']='true'
    with pytest.raises(ValueError):toon.validate(scene,snap)
    del actor['cues'][1]['hidden']
    for offset in (-.001,1.26,5.999,True,float('nan')):
        actor['cues'][1]['offset_seconds']=offset
        with pytest.raises(ValueError):toon.validate(scene,snap)
    actor['cues'][1].update(offset_seconds=1.75,subtitle_index=0)
    with pytest.raises(ValueError):toon.validate(scene,snap)

def test_review_extracts_actual_frame_index_and_pts_instead_of_ceil_seek_labels(tmp_path):
    import subprocess
    from ae_media_utils import ffmpeg
    video=tmp_path/'clock.mp4'
    subprocess.run([ffmpeg(),'-v','error','-y','-f','lavfi','-i','testsrc=size=64x64:rate=24:duration=0.25','-c:v','libx264','-pix_fmt','yuv420p',str(video)],check=True,capture_output=True)
    proof=toon.capture_frame(video,.09,tmp_path/'before.png',24,6)
    assert proof['frame_index']==2 and abs(proof['pts_seconds']-2/24)<.000001
    last=toon.capture_frame(video,99,tmp_path/'last.png',24,6)
    assert last['frame_index']==5 and abs(last['pts_seconds']-5/24)<.000001


def test_ae_mouth_levels_work_with_two_and_three_drawings():
    import json,subprocess
    start=toon.JSX.index('function mouthIndex(')
    expression=toon.JSX[start:toon.JSX.index('function related(',start)]
    assert 'if(mouths[0]&&mouths[2]&&mouths[mo])' in toon.JSX
    program=expression+"""
    const result=[]
    for(const half of [false,true])for(const speaking of [false,true])
        result.push([0,1,2].map(level=>mouthIndex(speaking,level,half)))
    console.log(JSON.stringify(result))
    """
    assert json.loads(subprocess.check_output(['node','-e',program]))==[[0,0,0],[0,2,2],[0,0,0],[0,1,2]]


def test_whisper_review_samples_actual_loud_frame_and_keeps_boundaries(tmp_path):
    _,scene,_,_=fixture(tmp_path/'whisper')
    f=scene['video_toon']
    f['samples']=[dict(at=i/24,level=2 if i in [12,60] else 0) for i in range(144)]
    scene['_video_toon_speech_samples']=toon.speech_samples(f,24)
    assert scene['_video_toon_speech_samples']==[dict(index=0,frame=12,fps=24,level=2)]
    assert .5 in toon.review_times(scene,24)
