import os
from pathlib import Path
import sys

import pytest

sys.path.insert(0,str(Path(__file__).resolve().parents[1] / 'worker'))


@pytest.mark.skipif(os.getenv('AIR_TEST_AE_TYPOGRAPHY') != '1', reason='Requires After Effects')
def test_enabled_ordinary_scene_uses_its_still_camera_incoming_source_and_recording(tmp_path):
    import cv2
    from PIL import Image, ImageDraw
    from ae_media_utils import ffmpeg, run
    from motion_automation_worker import digest
    from wuxia_scene_ae_job import execute

    image, previous, audio = (tmp_path/name for name in ('fantasy.png','previous.png','recorded.wav'))
    art = Image.new('RGB',(640,360),'#132953')
    ImageDraw.Draw(art).rectangle((290,125,349,234),fill='#40dc32')
    art.save(image)
    Image.new('RGB',(640,360),'#c01818').save(previous)
    run([ffmpeg(),'-v','error','-y','-f','lavfi','-i','sine=frequency=415:duration=3',
         '-ar','44100','-ac','2',str(audio)])
    still = {'id':'fantasy','metadata':{'sha256':digest(image)}}
    recorded = {'id':'recorded','metadata':{'sha256':digest(audio)}}
    cut = {'number':2,'start':1,'end':2.5,'source_kind':'image','source':still,'text':'second',
           'prepared_direction':{'keys':[{'t':t,'x':.5,'y':.5,'scale':1,'rotation':0,'opacity':100} for t in (0,1)],
                                 'fit':'contain','effects':[],'transition':'cut'},
           'editor_image_motion':{'id':'pan_left','from':{'x':6,'y':0,'scale':1.12},
                                  'to':{'x':-6,'y':0,'scale':1.12}}}
    frozen = {'ae_playbook':'scene_editor_ae/v1','project':{'id':'local-fixture'},'scenes':[cut],
              'audio':recorded,'motion':{'aspect':'16:9','fps':24},'subtitles':[],
              'incoming_transition':{'previous':1,'effect':'wipe_left','asset':{'id':'previous'},
                                     'kind':'image','duration':1,'fit':'contain'}}
    sources = {'fantasy':image,'recorded':audio,'previous':previous}
    clip, report = execute(frozen,tmp_path,lambda asset,_:sources[asset['id']],lambda *_:None,
                           lambda:None,'local-fixture',runner=object())
    capture = cv2.VideoCapture(str(clip))
    try:
        assert round(capture.get(cv2.CAP_PROP_FRAME_COUNT)) == 36
        def frame(number):
            capture.set(cv2.CAP_PROP_POS_FRAMES,number)
            ok,image = capture.read()
            assert ok
            return image
        assert frame(0)[500,100,2] > 150
        def green_center(image):
            return (image[:,:,1]>170).nonzero()[1].mean()
        assert green_center(frame(16)) > green_center(frame(35)) + 90
        assert report['audio_sha256'] == digest(audio)
    finally:
        capture.release()
