"""Current AIR Studio guidance, with bounded excerpts and source fingerprints."""
import hashlib
import re
import subprocess
from pathlib import Path

LIBRARY = {
 'docs/AI_CHAT_SHARED_CONTEXT.md':('chat',),
 'docs/AI_CHAT_FULL_PRODUCTION_SETUP.md':('chat',),
 'docs/DIRECTING_GUIDELINES.md':('directing',),
 'docs/SCENE_TOOL_ORCHESTRATION.md':('directing',),
 'docs/AE_FEATURE_INVENTORY_2026-12-03.md':('directing',),
 'docs/VIDEO_TOON_PRODUCTION.md':('directing',),
 'docs/DIRECTING_FEEDBACK.md':('directing',),
 'docs/SCENE_COMPLETION_DIRECTING_GUIDE.md':('directing',),
 'docs/SCENE_SOUND_DIRECTING_GUIDE.md':('sound',),
 'docs/CHARACTER_VOICE_AUDITION_GUIDE.md':('voice','sound'),
 'docs/LOCAL_AUDIO_REVIEW.md':('sound',),
 'docs/WUXIA_AE_PRODUCTION_PLAYBOOK.md':('wuxia',),
 'docs/wuxia-webtoon-production-defaults.md':('wuxia',),
 'docs/current-affairs-production-defaults.md':('current_affairs',),
 'docs/NEWS_URL_AUTOMATION.md':('current_affairs','sound','script'),
 'docs/NEWS_EXPLAINER_CONTRACT.md':('current_affairs','directing'),
 'docs/NEWS_NARRATION_STYLE.md':('current_affairs','voice','script'),
 'docs/CHAT_DIRECTION_WEB_SYNC.md':('directing','chat'),
 'docs/DIALOGUE_ACTING_PRODUCTION.md':('directing',),
 'docs/SCRIPT_WORKER_PRODUCTION_GUIDE.md':('script',),
}
TOPICS = {
 'directing':r'연출|감독|카메라|동작|말풍선|directing|camera|motion|กำกับ',
 'sound':r'음향|효과음|사운드|믹싱|오디오|배경음|음악|sound|audio|foley|audition|เสียง',
 'voice':r'성우|목소리|발화|대사.*간격|음성|voice|speech|พากย์',
 'wuxia':r'무협|무공|wuxia',
 'script':r'대본|시나리오|script',
 'current_affairs':r'시사|뉴스|기사|경제.*다큐|current.affairs|news',
 'chat':r'채팅|워커|chat|worker',
}


def chunks(text):
    result=[];heading='';buffer=[];start=1;length=0
    for number,line in enumerate(text.splitlines(),1):
        if line.startswith('#'):
            if buffer:result.append((start,number-1,heading,'\n'.join(buffer)));buffer=[];length=0
            heading=line.lstrip('# ').strip();start=number
        if length+len(line)>2600 and buffer:
            result.append((start,number-1,heading,'\n'.join(buffer)));buffer=[];length=0;start=number
        # A long single line is also bounded and labelled with the original line.
        while len(line)>2600:
            result.append((number,number,heading,line[:2600]));line=line[2600:];start=number
        if not buffer:start=number
        buffer.append(line);length+=len(line)+1
    if buffer:result.append((start,number,heading,'\n'.join(buffer)))
    return result


def guidance_context(workspace, message, *, operational=True):
    root=Path(workspace).resolve();catalog=[];candidates=[];warnings=[]
    topics={name for name,pattern in TOPICS.items() if re.search(pattern,message,re.I)}
    query=list(dict.fromkeys(t.lower() for t in re.findall(r'[가-힣A-Za-z0-9.]{2,32}',message)))[:32]
    for name,tags in LIBRARY.items():
        if not operational and name not in ('docs/AI_CHAT_SHARED_CONTEXT.md','docs/AI_CHAT_FULL_PRODUCTION_SETUP.md'):
            continue
        path=(root/name).resolve()
        if not path.is_relative_to(root):continue
        if not path.is_file():continue
        try:
            if path.stat().st_size>700000:continue
            raw=path.read_bytes();text=raw.decode('utf-8-sig');digest=hashlib.sha256(raw).hexdigest()
        except (OSError,UnicodeError):
            warnings.append('지침 문서 읽기 실패: '+name);continue
        title=next((s.lstrip('# ') for s in text.splitlines() if s.startswith('#')),name)
        catalog.append({'path':name,'title':title,'sha256':digest,'modified_ns':path.stat().st_mtime_ns,'characters':len(text)})
        explicit=Path(name).name.lower() in message.lower()
        if not explicit and not (set(tags)&topics) and not (not topics and tags==('chat',)):continue
        sections=chunks(text)
        for index,(first,last,heading,body) in enumerate(sections):
            haystack=(heading+' '+body).lower()
            hits=sum(min(3,haystack.count(token)) for token in query)
            score=(40 if explicit else 0)+hits*4+(4 if index==0 else 0)
            candidates.append((score,name,first,last,heading,body,digest,len(sections)==1))
    # Keep coverage across applicable guides before taking more matching sections.
    ranked=sorted(candidates,key=lambda c:(-c[0],c[1],c[2]));selected=[];used=set()
    for row in ranked:
        if row[1] not in used:selected.append(row);used.add(row[1])
    selected+= [row for row in ranked if row not in selected]
    excerpts=[];budget=30000
    for score,name,first,last,heading,body,digest,whole in selected:
        if len(excerpts)>=14 or budget<500:break
        body=body[:budget]
        excerpts.append({'source':name,'heading':heading,'line_start':first,'line_end':last,
                         'sha256':digest,'full_document':whole,'text':body})
        budget-=len(body)
    return {'catalog':catalog,'excerpts':excerpts,'warnings':warnings}


def repository_changes(workspace):
    """File names and commit metadata only; never upload file diffs or secrets."""
    root=Path(workspace)
    try:
        result=subprocess.run(['git','log','-6','--format=%H%x09%cI%x09%s'],cwd=root,
            stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,encoding='utf-8',timeout=5,
            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0),check=True)
        commits=[dict(zip(('sha','committed_at','subject'),line.split('\t',2))) for line in result.stdout.splitlines()]
        main=subprocess.run(['git','log','origin/main','-4','--format=%H%x09%cI%x09%s'],cwd=root,
            stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,encoding='utf-8',timeout=5,
            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        main_commits=[dict(zip(('sha','committed_at','subject'),line.split('\t',2))) for line in main.stdout.splitlines()] if main.returncode==0 else []
        result=subprocess.run(['git','status','--porcelain','--untracked-files=no','--','auth-web','worker','docs','scripts','AGENTS.md'],cwd=root,
            stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,encoding='utf-8',timeout=5,
            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0),check=True)
        changes=[line for line in result.stdout.splitlines() if not re.search(r'\.env|secret|credential|token',line,re.I)]
        return {'commits':commits,'local_origin_main_commits':main_commits,'local_changed_files':changes[:24],'local_changed_count':len(changes),
                'evidence_scope':'코드 기록/로컬 변경만 확인. 이 정보는 배포·워커 채택·미디어 검수 완료 증거가 아님.'}
    except (OSError,subprocess.SubprocessError):
        return {'warning':'에어스튜디오 코드 변경 기록을 읽지 못했습니다.'}
