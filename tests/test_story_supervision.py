import copy,json,uuid
from pathlib import Path
import pytest
from worker import story_animation_guidance as guidance
from worker import story_supervision_worker as worker
from worker import local_media_supervisor as media

def test_profile_duration_and_roster():
    value={'characters':[{'name':'Fixture','gender':'unknown','role':'fixture','character_design':'distinct test design'}],
           'scenes':[{'target_duration_seconds':30},{'target_duration_seconds':30}]}
    guidance.validate(value,{'script_style':guidance.STYLE,'duration_minutes':1})
    value['scenes'][0]['target_duration_seconds']=31
    with pytest.raises(ValueError):guidance.validate(value,{'script_style':guidance.STYLE,'duration_minutes':1})

def test_new_role_is_serialized():
    supervisor=media.Supervisor()
    assert supervisor.choose(['story_supervision'])=='story_supervision'
    assert media.role_command('story_supervision')[-2:]==[str(media.ROOT/'worker/story_supervision_worker.py'),'--once']

def test_native_provenance_and_alpha_are_required(tmp_path,monkeypatch):
    from PIL import Image
    from worker import codex_chat_images
    calls=[]
    def provenance(thread,checksum):
        calls.append(checksum)
        if thread!='native-fixture':raise ValueError('missing actual native event')
        return {'native_event_id':'technical-fixture-only'}
    monkeypatch.setattr(codex_chat_images,'verify_native_generation',provenance)
    image=tmp_path/'pose.png';Image.new('RGBA',(64,64),(1,2,3,255)).save(image)
    asset={'id':str(uuid.uuid4()),'path':str(image),'role':'pose','review_notes':'Technical fixture only','native_thread_id':'native-fixture'}
    value={'quality_notes':[],'assets':[asset]}
    with pytest.raises(ValueError,match='배경 픽셀'):worker.validate_local(value,{'kind':'artwork'},tmp_path,'native-fixture')
    assert calls
    asset['native_thread_id']='invented'
    with pytest.raises(ValueError,match='native event'):worker.validate_local(value,{'kind':'artwork'},tmp_path,None)
    outside=tmp_path.parent/'outside.png';asset['path']=str(outside)
    with pytest.raises(ValueError,match='범위'):worker.validate_local(value,{'kind':'artwork'},tmp_path,None)

def test_cancellation_stops_only_owned_audio():
    import time
    from worker.story_audio_review import cancellable_request
    from worker.codex_chat_process import ChatCancelled
    class Owner:
        stopped=False
        def stop(self):self.stopped=True;return True
    owner=Owner()
    def cancel():raise ChatCancelled()
    with pytest.raises(ChatCancelled):cancellable_request(lambda:time.sleep(.1),cancel,owner)
    assert owner.stopped
