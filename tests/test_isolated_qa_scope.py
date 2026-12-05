import importlib.util,json,uuid
from pathlib import Path
import pytest
spec=importlib.util.spec_from_file_location('qa_scope',Path(__file__).resolve().parents[1]/'scripts/air_worker_isolated_scope.py')
scope=importlib.util.module_from_spec(spec);spec.loader.exec_module(scope)

def registered(tmp_path):
    workspace=tmp_path/'workspace';output=workspace/'output';output.mkdir(parents=True)
    root=tmp_path/'AIR-Motion-Isolated-Closeout-test';root.mkdir()
    data={'contract':scope.CONTRACT,'id':str(uuid.uuid4()),'root':str(root),'distribution_allowed':False}
    record=output/'registration.json';record.write_text(json.dumps(data));(root/'.air-motion-test-root.json').write_text(json.dumps(data))
    return workspace,root,record

def test_unregistered_external_path_is_rejected(tmp_path):
    with pytest.raises(ValueError,match='registration'):scope.validate_scope(tmp_path/'outside/install',tmp_path/'workspace')

def test_matching_registered_private_child_is_allowed(tmp_path):
    workspace,root,record=registered(tmp_path);assert scope.validate_scope(root/'install',workspace,record)==root/'install'

def test_registration_cannot_authorize_a_different_child(tmp_path):
    workspace,root,record=registered(tmp_path)
    with pytest.raises(ValueError,match='exact registered child'):scope.validate_scope(root/'operational-worker',workspace,record)

def test_registration_itself_cannot_come_from_an_unowned_path(tmp_path):
    workspace,root,record=registered(tmp_path);foreign=tmp_path/'foreign.json';foreign.write_bytes(record.read_bytes())
    with pytest.raises(ValueError,match='checkout output'):scope.validate_scope(root/'install',workspace,foreign)

def test_parent_ownership_must_match_the_registration(tmp_path):
    workspace,root,record=registered(tmp_path);data=json.loads(record.read_text());data['id']=str(uuid.uuid4());(root/'.air-motion-test-root.json').write_text(json.dumps(data))
    with pytest.raises(ValueError,match='ownership mismatch'):scope.validate_scope(root/'install',workspace,record)
