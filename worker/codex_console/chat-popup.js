'use strict';
const token=document.querySelector('meta[name="local-token"]').content;
const messages=document.getElementById('messages'),input=document.getElementById('message'),send=document.getElementById('send'),edit=document.getElementById('scene-edit'),status=document.getElementById('status'),retry=document.getElementById('retry');
const bridge=new URLSearchParams(location.hash.slice(1)).get('bridge');
let loading=false,sending=false,busy=false,signature='',timer,webContext=null,source=null,sourceOrigin='',lastContext=0,operation=null,clientError='';
const pending=new Map(),taskCards=new Map(),taskActionPending=new Set();
let mutationVersion=0;
const lineBox=document.createElement('div'),taskBox=document.createElement('div');lineBox.className='chat-lines';taskBox.className='task-list';taskBox.setAttribute('aria-label','수정 요청 작업');messages.append(lineBox,taskBox);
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
    for(const card of taskCards.values()){const link=sceneLink(card.task.context);if(link)card.link.href=link;}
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
async function api(method='GET',body,path=''){
    const response=await fetch('/api/chat'+path,{method,headers:{'X-Codex-Local':token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(12000)});
    if(!response.ok){const failure=await response.json().catch(()=>null);throw Error(typeof failure?.detail==='string'?failure.detail:'로컬 Codex 요청을 처리하지 못했습니다. 연결 상태와 요청 정보를 확인해 주세요.');}
    return response.json();
}
const taskLabels={queued:'대기 중',checking:'저장 지시 확인 중',working:'수정 작업 중',reviewing:'결과 확인 중',awaiting_result:'응답 도착 · 결과 확인 대기',completed:'결과 등록 확인',failed:'실행 실패',interrupted:'실행 중단',result_failed:'결과 확인 필요',history:'이전 요청',cancelling:'취소 중',cancelled:'취소됨',cancel_pending:'취소 확인 필요'};
function sceneLink(context){
    if(!/^[a-f0-9-]{36}$/i.test(context?.project_id)||!Number.isSafeInteger(context?.scene_number)||context.scene_number<1)return null;
    return (sourceOrigin||'https://studio.airing.work')+'/std?'+new URLSearchParams({tab:'subtitle_vrew',projectId:context.project_id,scene:String(context.scene_number)});
}
function setText(node,text){if(node.textContent!==text)node.textContent=text;}
function updateTaskActions(card){
    const task=card.task,waiting=taskActionPending.has(task.id);
    card.cancel.hidden=!['queued','checking','working','reviewing','awaiting_result','cancelling','cancel_pending'].includes(task.state);
    card.cancel.disabled=waiting||task.state==='cancelling';
    setText(card.cancel,task.state==='cancelling'?'취소 중…':task.state==='cancel_pending'?'취소 다시 시도':'작업 취소');
    card.retry.hidden=!['failed','interrupted','result_failed'].includes(task.state);
    card.retry.disabled=waiting||busy;
    setText(card.retry,waiting?'처리 중…':'같은 요청 다시 시도');
}
async function taskAction(card,action){
    const task=card.task;if(taskActionPending.has(task.id))return;
    taskActionPending.add(task.id);mutationVersion++;updateTaskActions(card);clientError='';
    try{
        const data=await api('POST',{expected_attempt:task.attempt||1},'/tasks/'+encodeURIComponent(task.id)+'/'+action);
        render(data);
    }catch(error){clientError=error.message;status.textContent=clientError;status.classList.add('error');retry.hidden=false;}
    finally{taskActionPending.delete(task.id);updateTaskActions(card);void load();}
}
function renderTasks(tasks){
    for(const task of Object.values(tasks||{})){
        if(!task||typeof task.id!=='string')continue;
        let card=taskCards.get(task.id);
        if(!card){
            const root=document.createElement('article');root.className='task-card';root.dataset.taskId=task.id;
            const title=document.createElement('strong'),state=document.createElement('span'),detail=document.createElement('p'),elapsed=document.createElement('small'),link=document.createElement('a'),history=document.createElement('details'),summary=document.createElement('summary'),timeline=document.createElement('ol'),reply=document.createElement('p');
            state.className='task-state';detail.className='task-detail';elapsed.className='task-elapsed';elapsed.setAttribute('aria-live','off');link.textContent='씬 편집기 열기';link.target='_blank';link.rel='noopener noreferrer';summary.textContent='진행 기록과 작업 응답';reply.className='task-reply';history.append(summary,timeline,reply);root.append(title,state,detail,elapsed,link,history);taskBox.append(root);
            const actions=document.createElement('div'),cancel=document.createElement('button'),repeat=document.createElement('button');actions.className='task-actions';cancel.type='button';repeat.type='button';actions.append(cancel,repeat);root.append(actions);
            card={root,title,state,detail,elapsed,link,timeline,reply,cancel,retry:repeat,video:null,task};taskCards.set(task.id,card);
            cancel.onclick=()=>void taskAction(card,'cancel');repeat.onclick=()=>void taskAction(card,'retry');
        }
        if(card.task?.updated_at>task.updated_at)continue;
        card.task=task;card.root.dataset.state=task.state;updateTaskActions(card);
        setText(card.title,(task.context?.project_title||'수정 요청')+' · 씬 '+(task.context?.scene_number||''));
        setText(card.state,taskLabels[task.state]||'상태 확인 중');setText(card.detail,task.detail||'');
        const link=sceneLink(task.context);card.link.hidden=!link;if(link)card.link.href=link;
        const signature=JSON.stringify(task.timeline||[]);
        if(card.signature!==signature){card.signature=signature;card.timeline.replaceChildren();for(const event of task.timeline||[]){const line=document.createElement('li');line.textContent=new Date(event.at*1000).toLocaleTimeString('ko-KR')+' · '+event.detail;card.timeline.append(line);}}
        setText(card.reply,task.reply||'');
        if(task.state==='completed'&&task.result?.kind==='video'&&!card.video){
            const video=document.createElement('video');video.controls=true;video.preload='none';video.setAttribute('aria-label','씬 '+task.context.scene_number+' 완료 영상');
            video.src='/api/chat/tasks/'+encodeURIComponent(task.id)+'/media?local_token='+encodeURIComponent(token);
            video.addEventListener('error',()=>{card.detail.textContent='완료 영상을 불러오지 못했습니다. 연결을 확인하고 다시 시도해 주세요.';});
            const note=document.createElement('p');note.className='task-review';note.textContent=task.result.review_notes||'';card.root.append(video,note);card.video=video;
        }
        if(card.video&&task.state!=='completed'){card.video.pause();card.video.hidden=true;}else if(card.video)card.video.hidden=false;
    }
    updateElapsed();
}
function updateElapsed(){for(const card of taskCards.values()){const task=card.task;const end=task.verified_at||task.finished_at||(['failed','interrupted'].includes(task.state)?task.updated_at:Date.now()/1000);const seconds=Math.max(0,Math.floor(end-task.created_at));card.elapsed.textContent='경과 '+Math.floor(seconds/60)+'분 '+seconds%60+'초 · '+(task.attempt||1)+'회차 · 갱신 '+new Date(task.updated_at*1000).toLocaleTimeString('ko-KR');}}
setInterval(updateElapsed,1000);
function render(data){
    const follow=messages.scrollTop+messages.clientHeight>=messages.scrollHeight-60;
    if(!Array.isArray(data.messages)||typeof data.state!=='string')throw Error('올바르지 않은 작업자 응답입니다.');
    const next=JSON.stringify(data.messages);
    if(next!==signature){
        const atBottom=messages.scrollTop+messages.clientHeight>=messages.scrollHeight-60,initial=!signature;signature=next;lineBox.replaceChildren();
        if(!data.messages.length){const empty=document.createElement('p');empty.className='empty';const title=document.createElement('strong');title.textContent='무엇을 도와드릴까요?';empty.append(title,'대본이나 제작 작업을 Codex에게 요청하세요.');lineBox.append(empty);}
        for(const message of data.messages){
            const article=document.createElement('article'),name=document.createElement('strong'),text=document.createElement('p');
            article.className='message '+(message.role==='user'?'user':'assistant');name.textContent=message.role==='user'?'나':'Codex';text.textContent=String(message.text||'');article.append(name);
            if(message.context){const scope=document.createElement('span');scope.className='scope';scope.textContent=message.context.project_title+(message.context.scene_number?' · 씬 '+message.context.scene_number:'')+(message.mode==='scene_edit'?' · 수정 요청':'');article.append(scope);}
            article.append(text);lineBox.append(article);
        }
        if(initial||atBottom)messages.scrollTop=messages.scrollHeight;
    }
    renderTasks(data.tasks);
    if(follow)messages.scrollTop=messages.scrollHeight;
    busy=['queued','running','cancelling'].includes(data.state);status.textContent=data.error||clientError||({cancelling:'취소 요청을 처리하고 있습니다.',queued:'앞선 작업이 끝나기를 기다리고 있습니다.',running:'Codex가 작업하고 있습니다.',interrupted:'이전 응답이 중단되었습니다. 메시지를 다시 보내 주세요.'}[data.state]||'');
    status.classList.toggle('error',Boolean(data.error||clientError));retry.hidden=!(data.error||clientError);updateSend();for(const card of taskCards.values())updateTaskActions(card);
}
async function load(){
    if(loading||sending||taskActionPending.size)return;loading=true;updateSend();const version=mutationVersion;
    try{const data=await api();if(version===mutationVersion&&!taskActionPending.size)render(data);}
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
