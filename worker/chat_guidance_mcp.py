"""Per-request stdio MCP: owner-authorized AIR Studio documents, no shell/write API."""
import argparse
import hashlib
import json
import sys
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from worker.chat_desktop_sync import private_root
from worker.chat_guidance_library import LIBRARY,guidance_context


def binding_valid(root, path):
    try:
        data=json.loads(Path(path).read_text(encoding='utf-8'))
        return (data.get('enabled') is True and data.get('application_scope')=='air_studio'
            and Path(data['workspace']).resolve()==Path(root).resolve()
            and Path(path).resolve()==(private_root(root,data['owner_email'])/'desktop-binding.json').resolve())
    except (OSError,ValueError,KeyError,TypeError):return False


def tool_arguments(workspace, owner):
    binding=private_root(workspace,owner)/'desktop-binding.json'
    if not binding_valid(workspace,binding):return []
    script=Path(__file__).resolve()
    arguments=['-X','utf8',script.as_posix(),'--workspace',Path(workspace).resolve().as_posix(),'--binding',binding.resolve().as_posix()]
    return ['-c','mcp_servers.air_studio_guidance_v1.command='+json.dumps(Path(sys.executable).as_posix()),
            '-c','mcp_servers.air_studio_guidance_v1.args='+json.dumps(arguments,ensure_ascii=False),
            '-c','mcp_servers.air_studio_guidance_v1.startup_timeout_sec=10']


TOOLS=[
 {'name':'list_guidance','description':'List actual AIR Studio directing/sound/voice guidance documents and current SHA.',
  'inputSchema':{'type':'object','properties':{},'additionalProperties':False}},
 {'name':'search_guidance','description':'Find current relevant source sections in the approved AIR Studio guidance library.',
  'inputSchema':{'type':'object','properties':{'query':{'type':'string','maxLength':2000}},'required':['query'],'additionalProperties':False}},
 {'name':'read_guidance','description':'Read exact current AIR Studio document lines; use next_line to continue. This reads full originals without relying on a shell.',
  'inputSchema':{'type':'object','properties':{'path':{'type':'string'},'start_line':{'type':'integer','minimum':1},'max_lines':{'type':'integer','minimum':1,'maximum':100},'char_offset':{'type':'integer','minimum':0}},'required':['path'],'additionalProperties':False}}
]
for tool in TOOLS:tool['annotations']={'readOnlyHint':True,'destructiveHint':False,'idempotentHint':True,'openWorldHint':False}


class GuidanceTools:
    def __init__(self,workspace,binding):self.root=Path(workspace).resolve();self.binding=Path(binding)
    def call(self,name,arguments):
        if not binding_valid(self.root,self.binding):raise ValueError('이 계정의 AIR Studio 문서 읽기 연결을 확인해 주세요.')
        if not isinstance(arguments,dict):raise ValueError('문서 읽기 인수를 확인해 주세요.')
        if name=='list_guidance':return guidance_context(self.root,'')['catalog']
        if name=='search_guidance':
            query=arguments.get('query')
            if not isinstance(query,str) or not query.strip() or len(query)>2000:raise ValueError('검색어를 확인해 주세요.')
            return guidance_context(self.root,query)
        if name!='read_guidance':raise ValueError('읽기 전용 문서 도구만 사용할 수 있습니다.')
        name=arguments.get('path');first=arguments.get('start_line',1);count=arguments.get('max_lines',70);offset=arguments.get('char_offset',0)
        if not isinstance(name,str) or type(first) is not int or type(count) is not int or type(offset) is not int or offset<0 or first<1 or not 1<=count<=100:
            raise ValueError('문서 경로와 줄 범위를 확인해 주세요.')
        name=name.replace('\\','/')
        if '/' not in name:name='docs/'+name
        if name not in LIBRARY:raise ValueError('승인된 AIR Studio 지침 문서만 읽을 수 있습니다.')
        path=(self.root/name).resolve()
        if not path.is_relative_to(self.root) or not path.is_file() or path.stat().st_size>700000:
            raise ValueError('현재 지침 원문을 확인하지 못했습니다.')
        raw=path.read_bytes();lines=raw.decode('utf-8-sig').splitlines();selected=[];size=0;next_offset=None
        for number,line in enumerate(lines[first-1:first-1+count],first):
            if number==first:line=line[offset:]
            if selected and size+len(line)>16000:break
            selected.append((number,line[:16000]));size+=min(len(line),16000)
            if len(line)>16000:next_offset=(offset if number==first else 0)+16000;break
        last=selected[-1][0] if selected else first-1
        return {'source':name,'sha256':hashlib.sha256(raw).hexdigest(),'line_start':first,'line_end':last,
                'total_lines':len(lines),'next_line':last if next_offset is not None else last+1 if last<len(lines) else None,'next_char_offset':next_offset,
                'text':'\n'.join(str(number)+': '+line for number,line in selected),
                'full_document':first==1 and offset==0 and last==len(lines) and next_offset is None}


def serve(workspace,binding):
    tools=GuidanceTools(workspace,binding)
    for line in sys.stdin:
        if len(line)>32000:continue
        try:
            request=json.loads(line);identity=request.get('id');method=request.get('method');params=request.get('params') or {}
            if identity is None:continue
            if method=='initialize':
                version=params.get('protocolVersion','2025-06-18')
                result={'protocolVersion':version,'capabilities':{'tools':{}},'serverInfo':{'name':'air_studio_guidance','version':'1.0'}}
            elif method=='ping':result={}
            elif method=='tools/list':result={'tools':TOOLS}
            elif method=='tools/call':
                try:
                    value=tools.call(params['name'],params.get('arguments') or {})
                    result={'content':[{'type':'text','text':json.dumps(value,ensure_ascii=False)}]}
                except (OSError,ValueError,KeyError,UnicodeError) as error:
                    result={'isError':True,'content':[{'type':'text','text':str(error) if isinstance(error,ValueError) else '문서 읽기에 실패했습니다.'}]}
            else:
                print(json.dumps({'jsonrpc':'2.0','id':identity,'error':{'code':-32601,'message':'Method not found'}}),flush=True);continue
            print(json.dumps({'jsonrpc':'2.0','id':identity,'result':result},ensure_ascii=False),flush=True)
        except (ValueError,TypeError):continue


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--workspace',required=True);parser.add_argument('--binding',required=True)
    args=parser.parse_args();serve(args.workspace,args.binding)
