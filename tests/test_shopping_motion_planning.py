import copy
from pathlib import Path
from PIL import Image
import pytest
from worker.shopping_motion import sha
from worker.shopping_motion_planning import prepare_preservation, action_sha

@pytest.fixture(autouse=True)
def no_runtime_download_in_unit_tests(monkeypatch):
    monkeypatch.setattr('worker.shopping_face_landmarks.eye_candidates',lambda _:None)


def fixture(tmp_path):
    source=tmp_path/'fresh-source.png';Image.new('RGB',(720,1280),'beige').save(source)
    spec={'source':{'sha256':sha(source)},'instructions':'small gaze return only', 'existing_prompt':'fixed body',
          'aspect':'9:16','camera':'fixed','shopping_motion_policy':{'contract':'shopping_motion_policy/v1'}}
    return source,spec


class Reviewer:
    def __init__(self, passed=True, mode='eye_apertures'):
        self.passed=passed;self.mode=mode;self.calls=[]
    def _stage(self,job,stage,context,task):
        self.calls.append((stage,context))
        assert all(Path(p).is_file() for p in context['_local_image_paths'])
        if stage=='02_shopping_motion_plan':
            return {'mode':self.mode,'reason':'requested visible action','polygons':[
                [[315,170],[335,170],[338,174],[318,174]],[[385,170],[405,170],[408,174],[388,174]]]}
        assert context['candidate']['pixel_reviewed'] is False
        return dict(passed=self.passed,ocular_surfaces_only=self.passed,two_visible_eyes=True,action_compatible=True,notes=['test review'])


def test_new_source_prepares_and_independently_reviews_without_saved_coordinates(tmp_path):
    source,spec=fixture(tmp_path);reviewer=Reviewer();saved=[]
    result=prepare_preservation(reviewer,'new-job',spec,source,tmp_path,lambda:True,lambda **kw:saved.append(kw))
    assert result['source_sha256']==sha(source)
    assert result['instruction_sha256']==action_sha(spec)
    assert result['pixel_reviewed'] is True
    assert [call[0] for call in reviewer.calls]==['02_shopping_motion_plan','02_shopping_motion_mask_review']
    cached=saved[-1]['shopping_motion_preparation']
    reviewer.calls.clear()
    assert prepare_preservation(reviewer,'new-job',spec,source,tmp_path,lambda:True,lambda **_:None,cached)==result
    assert not reviewer.calls
    spec['instructions']='different gaze'
    prepare_preservation(reviewer,'new-job',spec,source,tmp_path,lambda:True,lambda **_:None,cached)
    assert len(reviewer.calls)==2


def test_failed_pixel_review_never_returns_mask_or_persists_approval(tmp_path):
    source,spec=fixture(tmp_path);saved=[];reviewer=Reviewer(passed=False)
    with pytest.raises(ValueError,match='no unreviewed mask'):
        prepare_preservation(reviewer,'new-job',spec,source,tmp_path,lambda:True,lambda **kw:saved.append(kw))
    assert saved[-1]['shopping_motion_preparation']['state']=='needs_attention'
    assert 'manifest' not in saved[-1]['shopping_motion_preparation']
    assert len(reviewer.calls)==4


def test_other_actions_are_preserved_and_stale_source_never_reaches_generation(tmp_path):
    source,spec=fixture(tmp_path);saved=[]
    assert prepare_preservation(Reviewer(mode='full_motion_required'),'job',spec,source,tmp_path,lambda:True,lambda **kw:saved.append(kw)) is None
    assert saved[-1]['shopping_motion_preparation']['state']=='full_motion_review_required'
    reviewer=Reviewer()
    with pytest.raises(ValueError,match='Scene changed'):
        prepare_preservation(reviewer,'job',spec,source,tmp_path,lambda:False,lambda **_:None)
    assert not reviewer.calls
    spec['source']['sha256']='0'*64
    with pytest.raises(ValueError,match='bytes changed'):
        prepare_preservation(reviewer,'job',spec,source,tmp_path,lambda:True,lambda **_:None)
    assert not reviewer.calls


def test_longform_has_no_preparation_or_source_io(tmp_path):
    assert prepare_preservation(object(),'job',{},tmp_path/'absent.png',tmp_path,lambda:True,lambda **_:None) is None
