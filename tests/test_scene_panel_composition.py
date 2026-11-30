import copy
import os
from pathlib import Path
import sys

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))

from scene_panel_composition import validate


def fixture_cut():
    def rect(x,y,w,h):
        return dict(x=x,y=y,w=w,h=h)
    return {
        'number':18,'start':.5,'end':2.,'source_kind':'image','source':{'id':'art-18'},
        'panel_source_asset_id':'art-18','text':'손목은 왜 그래?',
        'prepared_direction':{'fit':'contain','effects':[],'transition':'cut','keys':[
            dict(t=t,x=.5,y=.5,scale=1,rotation=0,opacity=100) for t in (0,1)]},
        'scene_panel_composition':{'version':1,'caption':'손목은 왜 그래?','captionStart':.93,'panels':[
            {'id':'face','name':'얼굴','crop':rect(0,0,.5,1),'frame':rect(.05,.15,.35,.6),'fit':'contain','start':0},
            {'id':'hand','name':'손목','crop':rect(.5,0,.5,1),'frame':rect(.48,.1,.46,.6),'fit':'cover','start':.38}
        ]}}


def test_only_bound_still_and_valid_rectangles_reach_native_render():
    from uploaded_video_passthrough import eligible
    scene=fixture_cut()
    assert validate(scene,{'aspect':'16:9'}) is scene['scene_panel_composition']
    plan={'scene':scene['prepared_direction']}
    assert not eligible(scene,plan)
    untouched={k:v for k,v in scene.items() if k!='scene_panel_composition'}
    assert eligible(untouched,plan)
    for change in ('wrong_source','wrong_kind','outside','bad_fit','late','nan'):
        bad=copy.deepcopy(scene)
        p=bad['scene_panel_composition']['panels'][1]
        if change=='wrong_source':bad['source']['id']='other-image'
        elif change=='wrong_kind':bad['source_kind']='video'
        elif change=='outside':p['crop']['x']=.9
        elif change=='bad_fit':p['fit']='stretch'
        elif change=='late':p['start']=1.51
        else:p['frame']['w']=float('nan')
        with pytest.raises(ValueError):validate(bad,{'aspect':'16:9'})


def test_claim_rejects_stale_panel_bindings_and_checks_mixed_native_contracts():
    from wuxia_worker_contract import claim_acknowledgement
    cut=fixture_cut()
    snapshot={'scenes':[cut],'motion':{'aspect':'16:9'}}
    request={'input':{'required_worker_contract':'ae_scene_panels/v1'}}
    assert claim_acknowledgement(snapshot,request,'mine')['worker_contract_ack']=={'contract':'ae_scene_panels/v1','lease_token':'mine'}
    snapshot['scenes'].append({'wuxia_timeline':{'contract':'wuxia_native_timeline/v3'}})
    with pytest.raises(ValueError,match='companion'):claim_acknowledgement(snapshot,request,'mine')
    request['input']['panel_companion_contract']='wuxia_native_timeline/v3'
    assert claim_acknowledgement(snapshot,request,'mine')['worker_contract_ack']['contract']=='ae_scene_panels/v1'
    snapshot['scenes'][1]['wuxia_timeline']['contract']='unknown'
    with pytest.raises(ValueError,match='Unsupported frozen'):claim_acknowledgement(snapshot,request,'mine')
    cut['source']['id']='replacement'
    with pytest.raises(ValueError,match='원화'):claim_acknowledgement(snapshot,request,'mine')


@pytest.mark.parametrize('extension',['webp','png','jpg'])
def test_render_input_matches_browser_first_upright_image_and_keeps_original(tmp_path,extension):
    from PIL import Image
    from scene_panel_composition import oriented_source
    original=tmp_path/f'original.{extension}'
    image=Image.new('RGBA',(12,6),(255,0,0,255))
    if extension=='jpg':
        exif=Image.Exif();exif[274]=6
        image.convert('RGB').save(original,exif=exif)
    else:
        image.paste((0,0,0,0),(6,0,12,6))
        later=Image.new('RGBA',image.size,(0,0,255,128))
        image.save(original,save_all=True,append_images=[later],duration=60,loop=0,lossless=True)
    initial=original.read_bytes()
    rendered=oriented_source(original,tmp_path)
    assert rendered!=original and original.read_bytes()==initial
    with Image.open(rendered) as actual:
        assert actual.n_frames==1 and actual.format=='PNG'
        assert actual.getpixel((2,2))[0]>245
        if extension=='jpg':assert actual.size==(6,12)
        else:assert actual.getpixel((10,4))[3]==0


@pytest.mark.skipif(os.getenv('AIR_TEST_AE_PANELS') != '1',reason='Requires Adobe After Effects and aerender')
@pytest.mark.parametrize('aspect',['16:9','9:16'])
def test_editor_request_renders_panels_on_recorded_scene_clock(tmp_path,aspect):
    import cv2
    from PIL import Image
    from ae_media_utils import ffmpeg,run
    from motion_automation_worker import digest
    from wuxia_scene_ae_job import execute

    image,audio=tmp_path/'art.png',tmp_path/'voice.wav'
    art=Image.new('RGB',(640,360),'#e02020')
    art.paste('#1850d0',(320,0,640,360));art.save(image)
    run([ffmpeg(),'-v','error','-y','-f','lavfi','-i','sine=frequency=360:duration=2.5',
         '-ar','44100','-ac','2',str(audio)])
    cut=fixture_cut()
    cut['source']['metadata']={'sha256':digest(image)}
    snapshot={'ae_playbook':'scene_editor_ae/v1','project':{'id':'local-fixture'},
              'scenes':[cut],'audio':{'id':'voice','metadata':{'sha256':digest(audio)}},
              'motion':{'aspect':aspect,'fps':30},'subtitles':[]}
    assets={'art-18':image,'voice':audio}
    path,report=execute(snapshot,tmp_path,lambda asset,_:assets[asset['id']],lambda *_:None,
                        lambda:None,'local-panel-test',runner=object())
    assert '웹툰 패널 구성' in report['effects'] and report['audio_sha256']==digest(audio)
    capture=cv2.VideoCapture(str(path))
    try:
        assert capture.get(cv2.CAP_PROP_FPS)==30 and round(capture.get(cv2.CAP_PROP_FRAME_COUNT))==45
        def frame(i):
            capture.set(cv2.CAP_PROP_POS_FRAMES,i)
            ok,picture=capture.read()
            assert ok
            return picture
        first,middle,last=frame(0),frame(14),frame(35)
        if aspect=='9:16':
            assert last.shape[:2]==(1920,1080)
            assert min(first[80,540])>245 and min(last[1840,540])>245
            # Read the internal 16:9 page in its original design coordinates.
            first,middle,last=[cv2.resize(im[656:1264],(1920,1080)) for im in (first,middle,last)]
        assert min(first[350,1300])>245 and min(first[370,106])>245  # delayed panel and contain margins
        assert first[370,450,2]>200 and first[370,450,0]<55
        assert 64<middle[350,1300,2]<220 and last[350,1300,2]<45 and last[350,1300,0]>180
        assert (first[875:995,380:1540].min(axis=2)<100).sum()==0
        assert (last[875:995,380:1540].min(axis=2)<100).sum()>500
    finally:
        capture.release()


@pytest.mark.skipif(os.getenv('AIR_TEST_AE_PANELS') != '1',reason='Requires Adobe After Effects and aerender')
def test_adjacent_panel_scenes_supply_native_first_and_last_frame_to_transitions(tmp_path):
    import cv2
    from PIL import Image
    from ae_media_utils import ffmpeg, run
    from editor_scene_motion import incoming_transition
    from wuxia_ae_playbook import outgoing_boundary

    art=tmp_path/'panels.png'
    picture=Image.new('RGB',(640,360),'#e02020');picture.paste('#1850d0',(320,0,640,360));picture.save(art)
    clip=tmp_path/'untouched.mp4'
    run([ffmpeg(),'-v','error','-y','-f','lavfi','-i','color=c=green:s=1920x1080:r=24:d=1.5',
         '-c:v','libx264','-pix_fmt','yuv420p',str(clip)])
    cut=fixture_cut()
    boundary={'asset':cut['source'],'duration':1.5,'scene_panel_composition':cut['scene_panel_composition'],
              'panel_source_asset_id':cut['panel_source_asset_id']}
    outgoing,_=outgoing_boundary({'number':17},clip,art,{'scene':18,**boundary},
                                  {'effect':'dissolve','seconds':.32},tmp_path,24)
    incoming=incoming_transition(clip,{'previous':18,'effect':'dissolve','kind':'image',**boundary},
                                 tmp_path,lambda *_:art,24)
    def frame(path,index):
        cap=cv2.VideoCapture(str(path))
        try:
            assert cap.get(cv2.CAP_PROP_FRAME_COUNT)==36
            cap.set(cv2.CAP_PROP_POS_FRAMES,index);ok,sample=cap.read();assert ok
            return sample
        finally:cap.release()
    into_panel,after_panel=frame(outgoing,35),frame(incoming,0)
    assert min(into_panel[20,20])>245 and min(after_panel[20,20])>245  # page margins, never full original
    assert into_panel[370,450,2]>200 and after_panel[370,450,2]>200
    assert min(into_panel[350,1300])>245  # entering frame at t=0: wrist is not visible
    assert after_panel[350,1300,2]<50 and after_panel[350,1300,0]>180  # exiting frame: wrist is visible
