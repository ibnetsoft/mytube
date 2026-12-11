import copy
import hashlib
import json
from pathlib import Path
import pytest
from PIL import Image, ImageDraw
from worker.horizontal_webtoon import validate_plan
from worker.webtoon_review import validate_review,write_review_jsx,prepare_review,validate_frozen_scene,run_isolated_script,white_text_region

FIXTURE=Path(__file__).parent/'fixtures/webtoon-review-plan.json'
def plan(): return json.loads(FIXTURE.read_text(encoding='utf-8'))

def originals(directory):
    paths={}
    for index,key in enumerate(('art-a','art-b')):
        image=Image.new('RGB',(640,360),'#edf1f5' if index==0 else '#d4e6ef');draw=ImageDraw.Draw(image)
        draw.rectangle((65,90,250,270),fill='#3177a5' if index==0 else '#a55e31');draw.ellipse((392,17,615,137),fill='white',outline='black',width=3)
        draw.text((425,50),'COME WITH ME?' if index==0 else 'WHAT IS THIS?',fill='black')
        path=directory/(key+'.png');image.save(path);paths[key]=path
    return paths

def bound_plan(paths):
    p=plan()
    for source in p['review']['sources']:source['sha256']=hashlib.sha256(paths[source['id']].read_bytes()).hexdigest()
    return p

def test_shared_valid_fixture_and_frozen_clock():
    p=plan();validate_plan(p,5);validate_review(p,5,p['review']['subtitles'],['art-a','art-b'],['pop'])
    assets=[{'id':s['id'],'metadata':{'sha256':s['sha256']}} for s in p['review']['sources']]
    scene={'number':1,'start':0,'end':5,'source':assets[0],'webtoon':{'plan':p,'sources':assets,'source_sha256':assets[0]['metadata']['sha256']}}
    snapshot={'subtitles':[{**s,'scene_number':1} for s in p['review']['subtitles']],'sounds':[{'id':'pop'}]}
    validate_frozen_scene(snapshot,scene)
    snapshot['subtitles'][0]['end']=1.6
    with pytest.raises(ValueError):validate_frozen_scene(snapshot,scene)

@pytest.mark.parametrize('change',[
    lambda p:p['shots'][0]['panels'][0].update(source_id='foreign'),
    lambda p:p['review']['bubbles'][0].update(box=[.1,.3,.2,.2]),
    lambda p:p['review']['bubbles'][0].update(start=2.4),
    lambda p:p['review']['captions'][0].update(text='invented'),
    lambda p:p['review']['captions'][1].update(start=1),
    lambda p:p['review']['sounds'][0].update(start=.5),
])
def test_unsafe_reviews_are_not_renderable(change):
    p=plan();change(p)
    with pytest.raises(ValueError):validate_plan(p,5)

def test_actual_multi_original_crops_and_mask_protect_all_other_pixels(tmp_path):
    paths=originals(tmp_path);p=bound_plan(paths)
    jsx,project,_=write_review_jsx(paths,p,tmp_path,5,24)
    data=json.loads(jsx.read_text(encoding='utf-8').split(';\n',1)[0][6:])
    assert data['panels'][0]['source_id']=='art-a' and data['panels'][1]['source_id']=='art-b'
    assert Image.open(data['panels'][0]['path']).getpixel((100,200))!=Image.open(data['panels'][1]['path']).getpixel((100,200))
    patch=Image.open(data['panels'][0]['patches'][0]['path'])
    assert patch.getpixel((100,200))[3]==0 and patch.getpixel((450,60))[3]==255
    assert data['panels'][0]['patches'][0]['end']==.5
    assert data['content_height']==900 and data['captions'][1]['start']==2.17
    assert 'app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES)' in jsx.read_text()
    paths['art-b'].write_bytes(b'replaced')
    with pytest.raises(ValueError,match='original changed'):write_review_jsx(paths,p,tmp_path,5,24)

def test_preparation_attaches_every_actual_original_and_overrides_untrusted_sha(tmp_path):
    paths=originals(tmp_path)
    snapshot={'duration':5,'subtitles':plan()['review']['subtitles'],'review':{'sources':[{'id':key,'file_name':value.name,'metadata':{'gcs_bucket':'b','gcs_path':key}} for key,value in paths.items()],'sounds':[{'id':'pop','metadata':{'editorial_event':'caption'}}]}}
    class Runner:
        def _stage(self,key,stage,context,task):
            assert len(context['sources'])==2 and all(Path(p).is_file() for p in context['_local_image_paths'])
            assert 'art-a' in str(context) and 'art-b' in str(context)
            return plan()
    def download(bucket,key,target):target.write_bytes(paths[key].read_bytes())
    output,sha=prepare_review(snapshot,tmp_path/'prepared',download,Runner())
    assert output.is_file() and sha==hashlib.sha256(paths['art-a'].read_bytes()).hexdigest()
    saved=json.loads((output.parent/'direction.json').read_text(encoding='utf-8'))['webtoon']
    assert saved['review']['sources'][1]['sha256']==hashlib.sha256(paths['art-b'].read_bytes()).hexdigest()

def test_owned_ae_adapter_closes_its_project_without_using_the_shared_helper(tmp_path,monkeypatch):
    import worker.webtoon_review as review
    jsx=tmp_path/'webtoon.jsx';jsx.write_text('// fixture');project=tmp_path/'webtoon.aep';calls=[]
    class Process:
        pid=12345
        def wait(self,timeout):calls.append(('wait',timeout));return 0
        def poll(self):return 0
    def launch(command,**options):
        calls.append(command);project.write_bytes(b'diagnostic-project');jsx.with_suffix('.status.txt').write_text('success|'+str(project))
        return Process()
    monkeypatch.setattr(review.subprocess,'Popen',launch)
    run_isolated_script(Path('AfterFX.exe'),jsx,project)
    assert '-m' in calls[0] and '-r' in calls[0] and ('wait',30) in calls
    wrapper=(tmp_path/'review-owned-instance.jsx').read_text()
    assert 'app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES)' in wrapper and 'app.quit()' in wrapper

def test_a_text_box_must_have_observed_white_margin(tmp_path):
    paths=originals(tmp_path);image=Image.open(paths['art-a'])
    assert white_text_region(image,[.66,.12,.23,.18])
    assert not white_text_region(image,[.1,.3,.2,.2])

def test_background_continuation_uses_its_scoped_token(monkeypatch):
    import worker.webtoon_review_continue as continuation
    import requests
    calls=[]
    class Response:
        ok=True
        def json(self):return {'state':'queued'}
    class Rows:
        def json(self):return [{'id':'review-run','updated_at':'revision','metadata':{}}]
    class AE:
        def _request(self,*args,**kwargs):return Rows()
    def post(url,**kwargs):calls.append(kwargs);return Response()
    monkeypatch.setattr(continuation,'_next_check',0)
    monkeypatch.setenv('WEBTOON_REVIEW_WORKER_TOKEN','scoped-secret')
    monkeypatch.setenv('SUPABASE_SERVICE_ROLE_KEY','different-db-secret')
    monkeypatch.setattr(requests,'post',post)
    assert continuation.process_one(AE(),'https://database',{})
    assert calls[0]['headers']['Authorization']=='Bearer scoped-secret'
