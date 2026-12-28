const el=id=>document.getElementById(id)
let items=[],page=1,version='',timer,pending=false
const n=v=>v.toLocaleString('ko-KR')
const normalized=value=>value.normalize('NFKC').toLowerCase().replace(/\s+/g,'').replace(/[×*]/g,'x')
function render(){
    const filter=el('filter').value,q=normalized(el('query').value)
    const list=items.filter(i=>(!q||normalized(i.name).includes(q)||normalized(i.code).includes(q))&&
        (filter==='all'||filter==='priced'&&i.price||filter==='member'&&i.member||filter==='stock'&&i.stock==='inStock'||filter==='ending'&&i.price&&(i.price%100===70||i.price%1000===700)))
    const last=Math.max(1,Math.ceil(list.length/40))
    page=Math.max(1,Math.min(page,last))
    el('items').replaceChildren()
    for(const i of list.slice((page-1)*40,page*40)){
        const tr=el('items').insertRow()
        const link=(label,url)=>Object.assign(document.createElement('a'),{textContent:label,href:url,target:'_blank',rel:'noreferrer'})
        const name=tr.insertCell()
        name.append(link(i.name,i.url),Object.assign(document.createElement('div'),{className:'meta',textContent:'#'+i.code}))
        tr.insertCell().textContent=i.price?n(i.price)+'원':i.member?'회원 전용':i.conflict?'가격 불일치':'미확인'
        tr.insertCell().textContent=({unknown:'미확인',inStock:'구매 가능',outOfStock:'품절'})[i.stock]
        tr.insertCell().append(link('쿠팡 검색 ↗','https://www.coupang.com/np/search?q='+encodeURIComponent(i.name)))
    }
    el('number').textContent=n(list.length)+'개 · '+page+' / '+last
    el('prev').disabled=page===1;el('next').disabled=page===last
}
async function update(action='status'){
    if(pending)return
    pending=true;clearTimeout(timer)
    try{
        const r=await fetch('/'+action,action==='status'?{}:{method:'POST',headers:{'X-Local-Request':document.querySelector('[name=local-request]').content}})
        const s=await r.json()
        if(!r.ok)throw Error(s.error||'연결을 확인하세요.')
        const mode=s.active?'pause':s.started&&!s.finished?'resume':'start'
        const button=el('run')
        button.dataset.mode=mode
        button.textContent={start:'코스트코 전체 상품 수집',resume:'이어서 수집',pause:'일시정지'}[mode]
        button.disabled=s.waitUntil>Date.now()
        el('retry').hidden=!s.finished||!s.failed||s.active
        for(const k of ['count','priced','member','available'])el(k).textContent=n(s[k])
        el('status').textContent=(s.active?'수집 중':!s.started?'버튼을 눌러 수집을 시작하세요.':s.complete?'수집 완료':s.finished?'일부 누락':'중지')+
            (s.started?'　'+s.pages+'페이지 확인 · 대기 '+s.remaining+'개 · 오류 '+s.failed+'건':'')
        el('progress').max=Math.max(1,s.pages+s.remaining+s.failed)
        el('progress').value=s.pages
        el('state').textContent=[s.groups?'메뉴 '+s.groups+'개':'',s.totalSpecial?'스페셜 할인 '+n(s.special)+' / '+n(s.totalSpecial)+'개':'',s.pending?'재시도 대기 '+s.pending+'건':'',s.conflicts?'가격 불일치 '+s.conflicts+'개':'',s.current,s.message,s.waitUntil>Date.now()?'다시 시도 가능 '+new Date(s.waitUntil).toLocaleString('ko-KR'):''].filter(Boolean).join(' · ')
        el('errors').hidden=!s.failed
        el('issues').replaceChildren(...s.errors.map(a=>Object.assign(document.createElement('div'),{textContent:a.join(' — ')})))
        const key=[s.started,s.pages,s.finished,s.conflicts].join('/')
        if(key!==version){
            items=await (await fetch('/items')).json()
            version=key;render()
        }
        if(s.active||button.disabled)timer=setTimeout(()=>update(),3500)
    }catch(e){el('status').textContent=e.message;timer=setTimeout(()=>update(),5000)}
    finally{pending=false}
}
el('run').onclick=()=>update(el('run').dataset.mode)
el('retry').onclick=()=>update('retry')
for(const id of ['filter','query'])el(id).oninput=()=>{page=1;render()}
el('prev').onclick=()=>{page--;render()}
el('next').onclick=()=>{page++;render()}
update()
