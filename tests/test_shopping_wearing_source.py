import copy
import hashlib
import io
from types import SimpleNamespace
from PIL import Image
import pytest
from worker import shopping_wearing_source as reuse


def test_exact_reuse_is_explicit_and_does_not_replace_a_new_pose_request():
    assert reuse.requests_exact_reuse('shop_cut_001 착장 이미지를 그대로 재사용한다','shop_cut_001')
    assert reuse.requests_exact_reuse('Reuse the same file from cut1','cut1')
    assert not reuse.requests_exact_reuse('cut1 얼굴을 그대로 재사용하고 새 자세를 그린다','cut1')
    assert not reuse.requests_exact_reuse('cut1 identity unchanged, generate a new angle','cut1')
    assert not reuse.requests_exact_reuse('이미지를 그대로 재사용','missing')


@pytest.mark.parametrize('number',[1,5])
def test_owned_selected_first_image_is_bound_and_reused_byte_for_byte(tmp_path,monkeypatch,number):
    from worker import cowork_scene_assets
    raw=io.BytesIO();Image.new('RGB',(1080,1920),'#343434').save(raw,format='PNG');raw=raw.getvalue();sha=hashlib.sha256(raw).hexdigest()
    selection={'asset_id':'asset','request_id':'first','attempt':1,'sha256':sha}
    tables={
        'std_ai_chat_project_links':{'project_id':'project'},
        'std_project_scenes':{'id':'scene1','updated_at':'r1','metadata':{'ai_chat_source_request_id':'script','image_asset_id':'asset','ai_chat_image_selection':selection}},
        'std_ai_chat_image_links':{'asset_id':'asset','artifact_id':'artifact','sha256':sha},
        'std_ai_chat_requests':{'mode':'image_generate','state':'completed','receipt':{'source_script_request_id':'script','source_scene_number':1},'progress':{'result':{'sha256':sha,'artifact_id':'artifact','review_notes':'Fixture reviewed source'}}},
        'std_project_assets':{'id':'asset','status':'assigned','asset_type':'image','metadata':{'sha256':sha,'ai_chat_artifact_id':'artifact','gcs_bucket':'bucket','gcs_path':'original.png'}},
        'std_ai_chat_artifacts':{'id':'artifact','sha256':sha,'bucket':'bucket','object_path':'original.png'},
    }
    class Store:
        def request(self,method,table,params):
            assert method=='GET' and params['limit']=='1'
            if table in ('std_ai_chat_project_links','std_ai_chat_requests','std_ai_chat_image_links','std_ai_chat_artifacts'):assert params['owner_email']=='eq.owner'
            return [copy.deepcopy(tables[table])],None
    monkeypatch.setattr(cowork_scene_assets,'_download_gcs_bytes',lambda bucket,path:raw)
    executor=SimpleNamespace(workspace=tmp_path,record={'id':'last','owner_email':'owner','context':{'project_id':'project','shopping_automation':True}},store=Store(),check_cancel=lambda:None)
    bundle={'candidate':{'structure':{'manual_image_prompts':{'cuts':[{'cut_id':'firstcut'}]}}},'request':{'shopping_asset_plan':{'model':{'id':'model'},'product_fingerprint':'product'}}}
    handoff={'image_prompt':'firstcut 이미지를 그대로 재사용한다'}
    def source():return {'script_request_id':'script','scene_number':number,'shopping_handoff':{'shot_role':'on_model_front','referenced_image_paths':['product.png']}}
    actual=source();reuse.bind_wearing_source(executor,actual,bundle,handoff)
    assert actual['shopping_handoff']['exact_wearing_reuse']
    output,info=reuse.prepare_reuse(executor,actual,tmp_path)
    assert output.read_bytes()==raw and info['sha256']==sha and info['generation_tool']=='reviewed_asset_reuse'
    assert info['source_reuse']['asset_id']=='asset'
    executor.record['message']='firstcut 이미지를 그대로 재사용한다'
    overridden=source();reuse.bind_wearing_source(executor,overridden,bundle,{'image_prompt':'New front pose'})
    assert overridden['shopping_handoff']['exact_wearing_reuse']
    executor.record['context']['project_id']='another'
    with pytest.raises(ValueError,match='소유 연결'):reuse.bind_wearing_source(executor,source(),bundle,handoff)
    executor.record['context']['project_id']='project';tables['std_ai_chat_artifacts']['sha256']='a'*64
    with pytest.raises(ValueError,match='저장소 연결'):reuse.bind_wearing_source(executor,source(),bundle,handoff)
