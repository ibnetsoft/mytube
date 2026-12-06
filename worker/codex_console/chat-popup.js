'use strict';
const token=document.querySelector('meta[name="local-token"]').content;
const messages=document.getElementById('messages'),input=document.getElementById('message'),send=document.getElementById('send'),edit=document.getElementById('scene-edit'),status=document.getElementById('status'),retry=document.getElementById('retry');
const bridge=new URLSearchParams(location.hash.slice(1)).get('bridge');
let loading=false,sending=false,busy=false,signature='',timer,webContext=null,source=null,sourceOrigin='',lastContext=0,operation=null,clientError='';
const pending=new Map();
try{input.value=localStorage.getItem('codex-chat-popup-draft')||'';}catch{}
input.addEventListener('input',()=>{operation=null;try{localStorage.setItem('codex-chat-popup-draft',input.value);}catch{}updateSend();});
function trustedOrigin(origin){try{const url=new URL(origin);return (url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname))||['https://studio.airing.work','https://mytube-ashy-seven.vercel.app','https://mytube-eclozers-projects.vercel.app','https://mytube-git-main-eclozers-projects.vercel.app'].includes(origin)||/^https:\/\/mytube-[a-z0-9]+-eclozers-projects\.vercel\.app$/.test(origin);}catch{return false;}}
function contextFresh(){return source&&!source.closed&&Date.now()-lastContext<15000;}
function target(){return [webContext?.project_id??null,webContext?.scene_number??null];}
function updateSend(){
    send.disabled=loading||sending||busy||!input.value.trim();
    edit.disabled=send.disabled||!contextFresh()||!webContext?.can_edit;
}
function updateContext(){
    const current=contextFresh()?webContext:null;
    document.getElementById('context-title').textContent=current?current.project_title+(current.scene_number?' · 씬 '+current.scene_number:' · 씬 선택 없음'):'연결된 프로젝트·씬 없음';
    document.getElementById('context-detail').textContent=current?(current.cut_id?current.cut_id+' · ':'')+(current.can_edit?'질문하거나 씬 수정 요청을 보낼 수 있습니다.':'연출 화면에서 씬을 선택하면 수정 요청을 보낼 수 있습니다.'):'웹의 AI채팅 버튼으로 열고 프로젝트와 씬을 선택해 주세요.';
    updateSend();
}
window.addEventListener('message',event=>{
    if(!bridge||event.data?.bridge!==bridge||!trustedOrigin(event.origin)||!event.source)return;
    if(source&&(source!==event.source||sourceOrigin!==event.origin))return;
    if(event.data.type==='air:chat:context'){
        source=event.source;sourceOrigin=event.origin;webContext=event.data.context;lastContext=Date.now();updateContext();
    }else if(event.data.type==='air:chat:prepared'){
        const request=pending.get(event.data.id);if(!request)return;
        pending.delete(event.data.id);clearTimeout(request.timer);
        if(event.data.error)request.reject(new Error(event.data.error));else request.resolve(event.data.prepared);
    }
});
function prepare(mode,message){
    if(!source||source.closed){if(mode==='scene_edit')throw Error('웹 연출 화면에서 수정할 씬을 선택해 주세요.');return Promise.resolve({context:null,receipt:null});}
    const key=JSON.stringify([mode,message,target()]);
    if(!operation||operation.key!==key)operation={key,id:crypto.randomUUID(),prepared:null};
    if(operation.prepared)return Promise.resolve(operation.prepared);
    return new Promise((resolve,reject)=>{
        const id=operation.id;
        pending.set(id,{resolve:value=>{if(operation?.id===id)operation.prepared=value;resolve(value);},reject,timer:setTimeout(()=>{pending.delete(id);reject(Error('웹 연결 또는 저장 결과를 확인하지 못했습니다. 웹 창을 확인하고 다시 시도해 주세요.'));},40000)});
        source.postMessage({type:'air:chat:prepare',bridge,id,mode,message,target:target()},sourceOrigin);
    });
}
async function api(method='GET',body){
    const response=await fetch('/api/chat',{method,headers:{'X-Codex-Local':token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw Error('로컬 Codex 요청을 처리하지 못했습니다. 연결 상태와 요청 정보를 확인해 주세요.');
    return response.json();
}
function render(data){
    if(!Array.isArray(data.messages)||typeof data.state!=='string')throw Error('올바르지 않은 작업자 응답입니다.');
    const next=JSON.stringify(data.messages);
    if(next!==signature){
        const atBottom=messages.scrollTop+messages.clientHeight>=messages.scrollHeight-60,initial=!signature;signature=next;messages.replaceChildren();
        if(!data.messages.length){const empty=document.createElement('p');empty.className='empty';const title=document.createElement('strong');title.textContent='무엇을 도와드릴까요?';empty.append(title,'대본이나 제작 작업을 Codex에게 요청하세요.');messages.append(empty);}
        for(const message of data.messages){
            const article=document.createElement('article'),name=document.createElement('strong'),text=document.createElement('p');
            article.className='message '+(message.role==='user'?'user':'assistant');name.textContent=message.role==='user'?'나':'Codex';text.textContent=String(message.text||'');article.append(name);
            if(message.context){const scope=document.createElement('span');scope.className='scope';scope.textContent=message.context.project_title+(message.context.scene_number?' · 씬 '+message.context.scene_number:'')+(message.mode==='scene_edit'?' · 수정 요청':'');article.append(scope);}
            article.append(text);messages.append(article);
        }
        if(initial||atBottom)messages.scrollTop=messages.scrollHeight;
    }
    busy=['queued','running'].includes(data.state);status.textContent=data.error||clientError||({queued:'앞선 작업이 끝나기를 기다리고 있습니다.',running:'Codex가 작업하고 있습니다.',interrupted:'이전 응답이 중단되었습니다. 메시지를 다시 보내 주세요.'}[data.state]||'');
    status.classList.toggle('error',Boolean(data.error||clientError));retry.hidden=!(data.error||clientError);updateSend();
}
async function load(){
    if(loading||sending)return;loading=true;updateSend();
    try{render(await api());}
    catch{status.textContent='로컬 작업자에 연결하지 못했습니다. 대본워커 실행 상태를 확인하고 다시 시도해 주세요.';status.classList.add('error');retry.hidden=false;}
    finally{loading=false;updateContext();schedule();}
}
function schedule(){clearTimeout(timer);timer=setTimeout(load,busy?1500:5000);}
document.getElementById('chat-form').addEventListener('submit',async event=>{
    event.preventDefault();const message=input.value.trim(),mode=event.submitter===edit?'scene_edit':'chat';if(!message||loading||sending||busy)return;
    clearTimeout(timer);sending=true;clientError='';updateSend();input.readOnly=true;
    try{
        status.textContent=mode==='scene_edit'?'선택 씬의 수정 요청을 저장하고 있습니다…':'현재 선택 정보를 확인하고 있습니다…';
        const prepared=await prepare(mode,message);
        if(!operation)operation={key:'standalone',id:crypto.randomUUID(),prepared};
        render(await api('POST',{message,mode,context:prepared.context,receipt:prepared.receipt,request_id:operation.id}));
        input.value='';operation=null;try{localStorage.removeItem('codex-chat-popup-draft');}catch{}input.focus();
    }catch(error){clientError=(operation?.prepared?.receipt?.stage==='direction_saved'?'씬 수정 지시는 웹에 저장되었습니다. ':'')+error.message+' 입력 내용은 보관했습니다.';status.textContent=clientError;status.classList.add('error');retry.hidden=false;}
    finally{sending=false;input.readOnly=false;updateSend();schedule();}
});
input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing&&event.keyCode!==229){event.preventDefault();if(!send.disabled)document.getElementById('chat-form').requestSubmit(send);}});
document.getElementById('close').onclick=()=>window.close();
document.addEventListener('keydown',event=>{if(event.key==='Escape')window.close();});
retry.onclick=()=>void load();
window.addEventListener('focus',()=>{if(source)source.postMessage({type:'air:chat:context-request',bridge},sourceOrigin);void load();});
window.addEventListener('pagehide',()=>clearTimeout(timer));
input.focus();updateContext();void load();
