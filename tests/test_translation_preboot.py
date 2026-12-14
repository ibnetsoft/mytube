import json
import pytest
from worker.unified_server import lanes

@pytest.mark.parametrize('kind,marker,boot,allowed',[
 ('script_services','translation',1234,True),
 ('script_services','translation',None,False),
 ('script_services','translation',900,False),
 ('script_services','translation',1010,False),
 ('script_services','uploading',1234,False),
 ('script_services','two_jobs',1234,False),
 ('ae','translation',1234,False),
 ('air_motion','translation',1234,False),
])
def test_translation_preboot(tmp_path,monkeypatch,kind,marker,boot,allowed):
    root=tmp_path/'engines'/kind
    root.mkdir(parents=True)
    state=dict(status='working',pid=234,signal=1000.5,detail='대본·번역·준비 서비스 실행 중: worker.codex_subtitle_translation.process_one')
    if marker=='two_jobs':state['detail']+=', other work'
    if marker=='uploading':state['status']='uploading'
    data=json.dumps(state)
    (root/'state.json').write_text(data)
    monkeypatch.setattr(lanes,'_script_host_gone',lambda pid:boot)
    lane=lanes.Lane(kind,tmp_path,tmp_path)
    assert lane.uncertain != allowed
    assert (root/'state.json').exists() != allowed
    if allowed:assert next(root.glob('translation-preboot-*.json')).read_text()==data
