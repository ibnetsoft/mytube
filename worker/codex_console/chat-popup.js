'use strict';
const token=document.querySelector('meta[name="local-token"]').content;
const messages=document.getElementById('messages'),input=document.getElementById('message'),send=document.getElementById('send'),status=document.getElementById('status'),retry=document.getElementById('retry');
let loading=false,sending=false,busy=false,signature='',timer;
try{input.value=localStorage.getItem('codex-chat-popup-draft')||'';}catch{}
input.addEventListener('input',()=>{try{localStorage.setItem('codex-chat-popup-draft',input.value);}catch{}updateSend();});
function updateSend(){send.disabled=loading||sending||busy||!input.value.trim();}
async function api(method='GET',body){
    const response=await fetch('/api/chat',{method,headers:{'X-Codex-Local':token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw new Error('worker_unavailable');
    return response.json();
}
function render(data){
    if(!Array.isArray(data.messages)||typeof data.state!=='string')throw new Error('invalid_reply');
    const next=JSON.stringify(data.messages);
    if(next!==signature){
        const atBottom=messages.scrollTop+messages.clientHeight>=messages.scrollHeight-60;
        const initial=!signature;signature=next;
        messages.replaceChildren();
        if(!data.messages.length){const empty=document.createElement('p');empty.className='empty';const title=document.createElement('strong');title.textContent='무엇을 도와드릴까요?';empty.append(title,'대본이나 제작 작업을 Codex에게 요청하세요.');messages.append(empty);}
        for(const message of data.messages){
            const article=document.createElement('article'),name=document.createElement('strong'),text=document.createElement('p');
            article.className='message '+(message.role==='user'?'user':'assistant');name.textContent=message.role==='user'?'나':'Codex';text.textContent=String(message.text||'');article.append(name,text);messages.append(article);
        }
        if(initial||atBottom)messages.scrollTop=messages.scrollHeight;
    }
    busy=['queued','running'].includes(data.state);
    status.textContent=data.error||({queued:'앞선 작업이 끝나기를 기다리고 있습니다.',running:'Codex가 작업하고 있습니다.',interrupted:'이전 응답이 중단되었습니다. 메시지를 다시 보내 주세요.'}[data.state]||'');
    status.classList.toggle('error',Boolean(data.error));retry.hidden=!data.error;updateSend();
}
async function load(){
    if(loading||sending)return;
    loading=true;updateSend();
    try{render(await api());}
    catch{status.textContent='로컬 작업자에 연결하지 못했습니다. 대본워커 실행 상태를 확인하고 다시 시도해 주세요.';status.classList.add('error');retry.hidden=false;}
    finally{loading=false;updateSend();schedule();}
}
function schedule(){clearTimeout(timer);timer=setTimeout(load,busy?1500:5000);}
document.getElementById('chat-form').addEventListener('submit',async event=>{
    event.preventDefault();const message=input.value.trim();if(!message||loading||sending||busy)return;
    clearTimeout(timer);sending=true;updateSend();
    try{render(await api('POST',{message}));input.value='';try{localStorage.removeItem('codex-chat-popup-draft');}catch{}input.focus();}
    catch{status.textContent='전송을 확인하지 못했습니다. 입력 내용을 보관했습니다. 연결을 다시 확인한 뒤 보내 주세요.';status.classList.add('error');retry.hidden=false;}
    finally{sending=false;updateSend();schedule();}
});
input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing&&event.keyCode!==229){event.preventDefault();if(!send.disabled)document.getElementById('chat-form').requestSubmit();}});
document.getElementById('close').onclick=()=>window.close();
document.addEventListener('keydown',event=>{if(event.key==='Escape')window.close();});
retry.onclick=()=>void load();
window.addEventListener('focus',()=>void load());
window.addEventListener('pagehide',()=>clearTimeout(timer));
input.focus();void load();
