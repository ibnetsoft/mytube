import copy
import hashlib
from pathlib import Path
import pytest
from worker import shorts_resources as r
from worker import shorts_production as s
from worker.script_start_request import StartRequest
from worker.web_topic_submissions import generation_request

BASE = dict(mode='new', production_mode='standard', title='기어의 회전', category='지식',
    language='ko', setting_country='한국', era_region='현대', image_style='실사',
    output_format=dict(version=1, mode='shorts', aspect_ratio='9:16'),
    shorts_production=dict(version=1, target_seconds=60, structure='explain'))

@pytest.mark.parametrize('item', r.catalog()['categories'], ids=lambda i:i['id'])
def test_source_web_request_all_stages_and_package(item):
    root=Path(__file__).resolve().parents[1]
    assert hashlib.sha256((root/item['source_path']).read_bytes()).hexdigest()==item['source_sha256']
    brief={**copy.deepcopy(BASE), 'story':'접촉과 회전 방향 설명', 'duration_minutes':1,
        'shorts_resource':dict(version=1,category_id=item['id'],source_sha256=item['source_sha256'])}
    request=StartRequest.model_validate(generation_request(dict(id='brief',request_data=brief))).model_dump()
    assert request['image_style']==item['image_style']
    assert request['duration_seconds']==60
    assert request['manual_stages'] is True
    for index in range(5):
        task=s.stage_task(index,request)
        assert item['direction'] in task and item['source_sha256'] in task
        assert '9:16' in task
    package=s.attach({'structure':{}},request)
    assert package['structure']['shorts_resource']==brief['shorts_resource']
    assert package['render_settings']['shorts_resource']==brief['shorts_resource']

def test_bad_and_stale_resource_never_silently_falls_back():
    first=r.catalog()['categories'][0]
    for bad in ({'version':1,'category_id':'missing'}, {'version':1,'category_id':first['id'],'source_sha256':'stale'}):
        with pytest.raises(ValueError):StartRequest.model_validate({**BASE,'shorts_resource':bad})
    with pytest.raises(ValueError):StartRequest.model_validate({'mode':'new','shorts_resource':{'version':1,'category_id':first['id']}})
    assert r.selected(BASE) is None
    assert r.stage_task(0,BASE)==''
    old={'structure':{}}
    assert s.attach(old,{'mode':'new'}) is old
