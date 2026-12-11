import io
import json
from pathlib import Path
import pytest
from worker.chat_desktop_sync import private_root,atomic_json
from worker.chat_guidance_mcp import GuidanceTools,tool_arguments,serve

OWNER='owner@example.invalid'


def setup(root):
    binding=private_root(root,OWNER)/'desktop-binding.json'
    atomic_json(binding,{'application_scope':'air_studio','enabled':True,'owner_email':OWNER,'workspace':str(root)})
    source=root/'docs/SCENE_SOUND_DIRECTING_GUIDE.md';source.parent.mkdir(parents=True)
    source.write_text('# 씬 음향 지침\n사건음은 실제 접촉에 맞춘다.\n강조음은 편집 박자에 맞춘다.\n최종 음성을 먼저 확정한다.\n믹싱 뒤 최종 파일을 검수한다.',encoding='utf-8')
    return binding,source


def test_current_original_can_be_read_in_complete_pages_without_shell(tmp_path):
    binding,source=setup(tmp_path);tools=GuidanceTools(tmp_path,binding)
    first=tools.call('read_guidance',{'path':'SCENE_SOUND_DIRECTING_GUIDE.md','max_lines':3})
    second=tools.call('read_guidance',{'path':first['source'],'start_line':first['next_line']})
    assert first['next_line']==4 and second['next_line'] is None
    assert first['sha256']==second['sha256'] and first['line_end']==3
    assert '실제 접촉' in first['text'] and '최종 파일' in second['text']
    source.write_text('# 새 음향 지침\n현재 원문 변경',encoding='utf-8')
    assert tools.call('read_guidance',{'path':first['source']})['sha256']!=first['sha256']


def test_private_files_and_arbitrary_commands_are_not_tools(tmp_path):
    binding,_=setup(tmp_path);tools=GuidanceTools(tmp_path,binding)
    for args in [{'path':'../.env'},{'path':'docs/private.md'},{'path':'C:/Users/private.txt'},{'path':'SCENE_SOUND_DIRECTING_GUIDE.md','max_lines':101}]:
        with pytest.raises(ValueError):tools.call('read_guidance',args)
    with pytest.raises(ValueError):tools.call('exec_command',{'cmd':'anything'})


def test_binding_revocation_and_owner_path_mismatch_deny_reading(tmp_path):
    binding,_=setup(tmp_path);tools=GuidanceTools(tmp_path,binding)
    data=json.loads(binding.read_text());data['owner_email']='other@example.invalid';atomic_json(binding,data)
    assert not tool_arguments(tmp_path,OWNER)
    with pytest.raises(ValueError):tools.call('list_guidance',{})


def test_stdio_initialization_and_tool_call_return_only_json_protocol(tmp_path,monkeypatch):
    binding,_=setup(tmp_path)
    requests=[{'jsonrpc':'2.0','id':1,'method':'initialize','params':{'protocolVersion':'2025-06-18'}},
              {'jsonrpc':'2.0','method':'notifications/initialized'},
              {'jsonrpc':'2.0','id':2,'method':'tools/list'},
              {'jsonrpc':'2.0','id':3,'method':'tools/call','params':{'name':'read_guidance','arguments':{'path':'SCENE_SOUND_DIRECTING_GUIDE.md'}}}]
    output=io.StringIO();monkeypatch.setattr('sys.stdin',io.StringIO('\n'.join(json.dumps(r) for r in requests)));monkeypatch.setattr('sys.stdout',output)
    serve(tmp_path,binding);responses=[json.loads(line) for line in output.getvalue().splitlines()]
    assert [r['id'] for r in responses]==[1,2,3]
    assert all(t['annotations']['readOnlyHint'] for t in responses[1]['result']['tools'])
    assert '실제 접촉' in responses[2]['result']['content'][0]['text']


def test_per_request_configuration_has_no_global_hook_or_owner_secret(tmp_path):
    setup(tmp_path);arguments=tool_arguments(tmp_path,OWNER)
    assert any('air_studio_guidance_v1.command=' in a for a in arguments)
    assert OWNER not in ' '.join(arguments) and not any('notify=' in a for a in arguments)


def test_a_long_single_line_is_not_silently_reported_as_fully_read(tmp_path):
    binding,source=setup(tmp_path);source.write_text('가'*20000,encoding='utf-8');tools=GuidanceTools(tmp_path,binding)
    first=tools.call('read_guidance',{'path':'SCENE_SOUND_DIRECTING_GUIDE.md'})
    assert not first['full_document'] and first['next_line']==1 and first['next_char_offset']==16000
    second=tools.call('read_guidance',{'path':first['source'],'start_line':first['next_line'],'char_offset':first['next_char_offset']})
    assert second['next_line'] is None and len(second['text'])==4003
