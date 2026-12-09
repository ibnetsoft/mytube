"""Public progress from actual CLI events; never publish commands or tool output."""
import json
import re
import time


def safe_report(value):
    text=re.sub(r'```[\s\S]*?```','',str(value or ''))
    private=re.compile(r'(?i)(?:[a-z]:[\\/]|/(?:users|home|tmp|var|mnt)/|https?://|api[_ -]?key|token|secret|password|authorization|lease_token|sk-[a-z0-9]|비밀번호|인증\s*코드)')
    lines=[line.strip() for line in text.splitlines() if line.strip() and not private.search(line)
           and not line.lstrip().startswith(('$','>','PS ','node ','python ','Get-','::','{"','<'))]
    return '\n'.join(lines[:3]).replace('**','').replace('`','')[:600]


def event_progress(task,event,now=None):
    now=time.time() if now is None else now
    kind=event.get('type');item=event.get('item') or {};item_type=item.get('type')
    if kind not in ('item.started','item.completed'):return None
    if item_type=='agent_message' and kind=='item.completed':
        report=safe_report(item.get('text'))
        return {'worker_report':{'text':report,'at':now},'last_event_at':now} if report else None
    titles={'command_execution':'로컬 작업 명령','file_change':'편집 파일 저장','mcp_tool_call':'제작 도구 호출','image_generation':'이미지 생성','web_search':'참고 자료 검색'}
    if item_type not in titles:return None
    status='running' if kind=='item.started' else ('failed' if item.get('status')=='failed' or item.get('exit_code') not in (None,0) else 'completed')
    # Keep only event IDs/status privately for duplicate suppression, never raw
    # commands, tool arguments, tool results, paths or provider credentials.
    key=str(item.get('id') or '')
    seen=dict(task.get('_progress_event_states') or {})
    if key and seen.get(key)==status:return None
    if key:seen[key]=status
    previous=task.get('activity') or {}
    started=previous.get('started_at',now) if key and previous.get('event_id')==key else now
    title=titles[item_type]
    if item_type=='mcp_tool_call':
        arguments=item.get('arguments') or {}
        if isinstance(arguments,str):
            try:arguments=json.loads(arguments)
            except (ValueError,TypeError):arguments={}
        if isinstance(arguments,dict):
            caption=safe_report(arguments.get('title')).split('\n')[0][:100]
            if caption:title=caption
    suffix={'running':'실행 중','completed':'완료','failed':'실패'}[status]
    activity={'kind':item_type,'title':title,'status':status,'started_at':started,'at':now}
    # An opaque tool-event ID binds start/completion, without exposing inputs.
    if key:activity['event_id']=key
    return {'detail':title+' '+suffix,'activity':activity,'last_event_at':now,
            'completed_actions':int(task.get('completed_actions') or 0)+(1 if status=='completed' else 0),
            '_progress_event_states':dict(list(seen.items())[-100:])}
