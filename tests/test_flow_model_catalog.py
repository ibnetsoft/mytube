from types import SimpleNamespace
import pytest
from worker import flow_model_catalog as catalog


def test_uses_account_default_and_preserves_explicit_model(monkeypatch):
    catalog._resolve.cache_clear()
    monkeypatch.setattr(catalog,'read_models',lambda executable:[
        {'model':'available-default','isDefault':True,'inputModalities':['text','image'],'defaultReasoningEffort':'low'},
        {'model':'explicit-choice','inputModalities':['text','image'],'defaultReasoningEffort':'high'},
        {'model':'text-only','inputModalities':['text']},
    ])
    assert catalog.resolve(SimpleNamespace(executable='fixture',model=''))==('available-default','low')
    assert catalog.resolve(SimpleNamespace(executable='fixture',model='explicit-choice'))==('explicit-choice','high')
    with pytest.raises(ValueError,match='사용할 수 없습니다'):
        catalog.resolve(SimpleNamespace(executable='fixture',model='unsupported-global-model'))
    with pytest.raises(ValueError):catalog.resolve(SimpleNamespace(executable='fixture',model='text-only'))
    catalog._resolve.cache_clear()
