"""Read only an explicitly authorized AIR Studio thread via official app-server RPC.

No thread discovery, resume, model turn, global config/hook or daemon modification.
Refresh is automatic before a web answer; original desktop chats remain untouched.
"""
import hashlib
import json
import os
import queue
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path

ALLOWED = {'initialize', 'thread/read', 'thread/turns/list'}
AIR_TERMS = re.compile(r'에어\s*스튜디오|AIR\s*Studio|파천무혼|무협|씬|대본|대사|자막|패럴럭스|연출|음향|효과음|성우|발화|입모양|말풍선|원화|렌더|통합워커|대본워커|AI\s*채팅|채팅창|auth-web|LongformGenerator|DIRECTING_|SCENE_SOUND_', re.I)
TECHNICAL_CONTINUATION = re.compile(r'회귀\s*(?:검사|테스트)|\d+\s*개\s*(?:검사|테스트)|빌드|배포|운영\s*반영|원문\s*조회|커밋|SHA-?256',re.I)
OFF_TOPIC = re.compile(r'(?:에어\s*스튜디오|AIR\s*Studio).{0,12}(?:말고|제외하고)|다른\s*프로젝트\s*(?:질문|얘기)|개인(?:적인)?\s*(?:질문|이야기)|주민등록|통장번호|비밀번호|API[_ -]?KEY\s*[:=]|service_role\s*[:=]',re.I)


def private_root(workspace, owner):
    return Path(workspace)/'.runtime'/'chat-memory'/hashlib.sha256(owner.strip().lower().encode()).hexdigest()


class HistoryReader:
    def __init__(self, workspace, timeout=18):
        self.workspace=Path(workspace);self.timeout=timeout;self.serial=0;self.responses=queue.Queue()
    def __enter__(self):
        executable=shutil.which(os.getenv('CODEX_EXECUTABLE','codex'))
        if not executable:raise RuntimeError('Desktop history reader is unavailable')
        from worker.codex_local_chat import standalone_environment
        self.process=subprocess.Popen([executable,'app-server','--listen','stdio://'],cwd=self.workspace,
            stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,encoding='utf-8',
            env=standalone_environment(),creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        def read():
            for line in self.process.stdout:
                if len(line)>4_000_000:continue
                try:self.responses.put(json.loads(line))
                except ValueError:continue
            self.responses.put({'closed':True})
        threading.Thread(target=read,daemon=True).start()
        try:
            self.call('initialize',{'clientInfo':{'name':'air_studio_context_reader','version':'1.0'},'capabilities':{'experimentalApi':True}})
            self.process.stdin.write('{"method":"initialized","params":{}}\n');self.process.stdin.flush()
        except BaseException:
            self.__exit__(None,None,None);raise
        return self
    def call(self, method, params):
        if method not in ALLOWED:raise ValueError('Only history reads are authorized')
        self.serial+=1;identity=self.serial
        self.process.stdin.write(json.dumps({'id':identity,'method':method,'params':params})+'\n');self.process.stdin.flush()
        deadline=time.monotonic()+self.timeout
        while time.monotonic()<deadline:
            try:row=self.responses.get(timeout=max(.1,deadline-time.monotonic()))
            except queue.Empty:raise RuntimeError('Desktop history read timed out') from None
            if row.get('closed'):raise RuntimeError('Desktop history reader closed')
            if row.get('id')!=identity:continue
            if 'error' in row:raise RuntimeError('Desktop history read failed')
            return row['result']
        raise RuntimeError('Desktop history read timed out')
    def __exit__(self,*args):
        if self.process.stdin and not self.process.stdin.closed:self.process.stdin.close()
        try:self.process.wait(timeout=2)
        except subprocess.TimeoutExpired:
            self.process.terminate();self.process.wait(timeout=5)


def atomic_json(path, value):
    path.parent.mkdir(parents=True,exist_ok=True)
    temporary=path.with_name(path.name+'.'+str(os.getpid())+'.tmp')
    temporary.write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding='utf-8');temporary.replace(path)


def authorize(workspace, owner, thread_id, from_turn, reader_factory=HistoryReader):
    root=Path(workspace).resolve()
    with reader_factory(root) as reader:
        thread=reader.call('thread/read',{'threadId':thread_id,'includeTurns':False})['thread']
        if thread['id']!=thread_id or Path(thread['cwd']).resolve()!=root:
            raise ValueError('Source conversation must belong to this AIR Studio workspace')
        page=reader.call('thread/turns/list',{'threadId':thread_id,'limit':8,'itemsView':'summary','sortDirection':'desc'})
        turn=next((t for t in page['data'] if t['id']==from_turn),None)
        if not turn or not isinstance(turn.get('startedAt'),(float,int)):
            raise ValueError('Explicit consent turn is required')
    binding={'application_scope':'air_studio','owner_email':owner.strip().lower(),'thread_id':thread_id,
             'workspace':str(root),'from_turn':from_turn,'from_started_at':turn['startedAt'],
             'authorized_at':time.time(),'enabled':True}
    atomic_json(private_root(root,owner)/'desktop-binding.json',binding)
    return binding


def visible_excerpt(item):
    if item.get('type')=='userMessage':
        text='\n'.join(c.get('text','') for c in item.get('content',[]) if c.get('type')=='text')
        if text.startswith('# AGENTS.md') or '<environment_context>' in text:return ''
        if '## My request:' in text:text=text.split('## My request:',1)[1]
        role='user_request'
    elif item.get('type')=='agentMessage' and item.get('phase') in ('final_answer',None):
        text=item.get('text','');role='assistant_report'
    else:return ''
    if OFF_TOPIC.search(text):return ''
    # Copy only AIR Studio paragraphs. Never import tools, reasoning or raw logs.
    anchored=bool(AIR_TERMS.search(text))
    paragraphs=[p.strip() for p in re.split(r'\n\s*\n',text)
                if AIR_TERMS.search(p) or anchored and TECHNICAL_CONTINUATION.search(p)]
    text='\n\n'.join(paragraphs)
    text=re.sub(r'[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}','[개인 연락처 제외]',text)
    text=re.sub(r'\b(?:sk-[A-Za-z0-9_-]{12,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b','[비밀값 제외]',text)
    return {'role':role,'text':text[:6000]} if text else ''


def synchronize(workspace, owner, reader_factory=HistoryReader):
    root=Path(workspace).resolve();directory=private_root(root,owner);binding_path=directory/'desktop-binding.json'
    if not binding_path.is_file():return {'enabled':False,'turns':[]}
    binding=json.loads(binding_path.read_text(encoding='utf-8'))
    if (binding.get('application_scope')!='air_studio' or binding.get('owner_email')!=owner.strip().lower()
        or Path(binding.get('workspace','')).resolve()!=root or not binding.get('enabled')):
        return {'enabled':False,'turns':[]}
    cache_path=directory/'desktop-snapshot.json';cache={}
    if cache_path.is_file() and cache_path.stat().st_size<1_000_000:
        cache=json.loads(cache_path.read_text(encoding='utf-8'))
        if (cache.get('source_thread')!=binding['thread_id'] or cache.get('binding_from')!=binding['from_started_at'] or cache.get('application_scope')!='air_studio'
            or cache.get('owner_email')!=owner.strip().lower()):cache={}
    try:
        with reader_factory(root) as reader:
            thread=reader.call('thread/read',{'threadId':binding['thread_id'],'includeTurns':False})['thread']
            if thread['id']!=binding['thread_id'] or Path(thread['cwd']).resolve()!=root:
                raise ValueError('Desktop source workspace changed')
            page=reader.call('thread/turns/list',{'threadId':binding['thread_id'],'limit':40,'itemsView':'summary','sortDirection':'desc'})
        turns={t['turn_id']:t for t in cache.get('turns',[])}
        for turn in page['data']:
            if turn.get('status')!='completed' or (turn.get('startedAt') or 0)<binding['from_started_at']:continue
            excerpts=[value for item in turn.get('items',[]) if (value:=visible_excerpt(item))]
            if excerpts:turns[turn['id']]={'turn_id':turn['id'],'completed_at':turn.get('completedAt'),
                                         'messages':excerpts[:4]}
        result={'enabled':True,'application_scope':'air_studio','owner_email':owner.strip().lower(),'source_thread':binding['thread_id'],
                'binding_from':binding['from_started_at'],
                'history_window_turns':40,'completed_only':True,
                'synced_at':time.time(),'turns':sorted(turns.values(),key=lambda t:t.get('completed_at') or 0)[-40:]}
        atomic_json(cache_path,result);return result
    except Exception:
        return {**cache,'enabled':True,'stale':True,'warning':'데스크톱 대화 자동 조회 실패. 마지막 확인본만 사용하며 최신 대화를 읽었다고 말하지 말 것.','turns':cache.get('turns',[])}
