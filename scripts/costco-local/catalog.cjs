const fs = require('node:fs')
const path = require('node:path')
const {setTimeout: wait} = require('node:timers/promises')
const {load} = require('node:module').createRequire(path.resolve(__dirname,'../../auth-web/package.json'))('cheerio')
const {categories,parsePage} = require('../../auth-web/lib/costcoCatalog.ts')
const base = 'https://www.costco.co.kr'
const hour = 3600000
class Restricted extends Error {}

async function guestSession(){
    const req=require('node:module').createRequire(path.resolve(__dirname,'../../auth-web/package.json'))
    const {chromium}=req('playwright-core')
    const {createGuestReader}=require('../../auth-web/lib/costcoGuest.ts')
    const executablePath=req('@playwright/test').chromium.executablePath()
    const browser=await chromium.launch({headless:true,executablePath,downloadsPath:require('node:os').tmpdir()})
    try {
        const context=await browser.newContext({locale:'ko-KR',serviceWorkers:'block',acceptDownloads:false})
        const reader=await createGuestReader(context)
        return {
            read:async route=>{
                try{return await reader(base+route)}
                catch(e){if(e.status)throw new Restricted(e.message);throw e}
            },
            close:()=>browser.close()
        }
    }catch(e){await browser.close();throw e}
}

function classify(html,task) {
    const $ = load(html)
    const cards=$('sip-product-list-item')
    if(!cards.length && $('title').text().trim()==='Costco') throw Error('상품 목록이 표시되지 않았습니다.')
    const {rows,next}=parsePage(html,task)
    cards.each((i,a)=>{
        const el=$(a),row=rows[i]
        if(/회원\s*전용/.test(el.text())){row.member=true;row.price=null}
        if(/품절|재고\s*없음/.test(el.find('.out-of-stock, .product-stock, sip-product-stock-messages, .product-badge, .badge').text()) || /^품절/.test(el.text().trim()))row.stock='outOfStock'
    })
    return {rows,next,total:next?.total??task.total??rows.length}
}

function empty() {
    return {started:0,finished:0,waitUntil:0,groups:0,queue:[],pages:0,failures:[],items:{},special:{},totalSpecial:0,message:''}
}
function protectMemberPrice(item){
    if(item.member){
        item.price=null
        delete item.conflict
        delete item.checkPath
    }
}
function combine(state,task,result){
    const {rows,next,total}=result
    if(task.special&&task.start===1)state.totalSpecial=total
    if(!task.groupCodes)task.groupCodes=[]
    const seen=new Set(task.groupCodes)
    if(rows.some(i=>seen.has(i.code)))throw Error('같은 분류 안에서 페이지 상품이 중복됩니다.')
    for (const i of rows) {
        const id='id:'+i.code
        if(task.special)state.special[id]=true
        const old=state.items[id]
        if(!old) state.items[id]=i
        else{
            if(i.member)old.member=true
            if(old.price!==i.price&&i.price!==null&&old.price!==null){
                old.price=null;old.conflict=true
                old.checkPath=task.path
            }
            if(!old.conflict&&old.price===null)old.price=i.price
            if(!old.stockConflict&&old.stock==='unknown')old.stock=i.stock
            if(old.stock!==i.stock&&i.stock!=='unknown'){
                old.stock='unknown'
                old.stockConflict=true
            }
        }
        protectMemberPrice(state.items[id])
        seen.add(i.code)
    }
    state.pages++
    state.queue.shift()
    if(next)state.queue.unshift({...next,groupCodes:[...seen],special:task.special})
}

function summary(s,active=false) {
    const items=Object.values(s.items)
    const special=Object.keys(s.special).length
    const missing=s.totalSpecial>0&&special!==s.totalSpecial
    return {active,started:s.started,finished:s.finished,waitUntil:s.waitUntil,groups:s.groups,remaining:s.queue.length,
        pending:s.queue.filter(t=>t.retry).length,conflicts:items.filter(i=>i.conflict).length,
        pages:s.pages,failed:s.failures.length,errors:s.failures.map(t=>[t.path,t.reason]),count:items.length,
        priced:items.filter(i=>i.price!==null).length,member:items.filter(i=>i.member).length,
        available:items.filter(i=>i.stock==='inStock').length,special,totalSpecial:s.totalSpecial,
        current:s.queue[0]?.path||'',message:s.message,complete:!!s.finished&&!missing&&!s.failures.length&&!s.queue.length&&s.groups>0&&items.length>0}
}

// A price conflict is resolved only if the same public listing shows that
// price consistently on two independent reads. Never use a private price.
async function reconcile(s,read,delay,stopped,save){
    const checks=new Map()
    for(const item of Object.values(s.items)){
        if(item.member||!item.conflict||!item.checkPath)continue
        if(!checks.has(item.checkPath))checks.set(item.checkPath,[])
        checks.get(item.checkPath).push(item)
    }
    for(const [route,items] of checks){
        if(stopped())return
        s.message='가격이 달랐던 상품의 공개 목록을 다시 확인하고 있습니다.'
        try{
            const prices=async()=>{
                await wait(delay)
                if(stopped())return new Map()
                const html=await read(route)
                const start=Number(load(html)('.search-pagination-container').first().text().replace(/[,\s]/g,'').split('-')[0])
                const result=classify(html,{path:route,start})
                return new Map(result.rows.filter(i=>i.price&&!i.member).map(i=>[i.code,i.price]))
            }
            const a=await prices(),b=await prices()
            for(const i of items){
                if(a.has(i.code)&&a.get(i.code)===b.get(i.code)){
                    i.price=b.get(i.code)
                    delete i.conflict
                    delete i.checkPath
                }
            }
            save()
        }catch(e){if(e instanceof Restricted)throw e}
    }
}

function collector(folder,fixture,delay=1250) {
    fs.mkdirSync(folder,{recursive:true})
    const file=path.join(folder,'catalog.json')
    let s=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):empty()
    Object.values(s.items).forEach(protectMemberPrice)
    let active=false,stopping=false
    const save=()=>{
        fs.writeFileSync(file+'.new',JSON.stringify(s))
        fs.renameSync(file+'.new',file)
    }
    async function processQueue(){
        let session
        try{
            session=fixture?{read:fixture,close:async()=>{}}:await guestSession()
            const read=session.read
            if(!s.groups){
                const menu=categories(await read('/'),true)
                s.queue=menu.map(t=>({...t,special:t.path.endsWith('/c/SpecialPriceOffers')}))
                s.groups=s.queue.length
                save()
            }
            while(s.queue.length&&!stopping){
                await wait(delay)
                if(stopping)break
                const task=s.queue[0]
                try{
                    const result=classify(await read(task.path),task)
                    combine(s,task,result)
                }catch(e){
                    if(e instanceof Restricted)throw e
                    if(!task.retry){
                        task.retry=1
                        s.queue.push(s.queue.shift())
                    }else{
                        s.failures.push({...task,reason:e.message})
                        s.queue.shift()
                    }
                }
                save()
            }
            if(!s.queue.length&&!stopping)await reconcile(s,read,delay,()=>stopping,save)
            if(!s.queue.length&&!stopping){
                s.finished=Date.now()
                s.message=summary(s).complete?'전체 메뉴 확인 완료':'누락이 있어 일부 결과만 표시합니다.'
            }else s.message='일시정지했습니다. 버튼을 누르면 이어서 수집합니다.'
        }catch(e){
            if(e instanceof Restricted)s.waitUntil=Date.now()+6*hour
            s.message=e.message
        }finally{
            await session?.close().catch(()=>{})
            active=false
            save()
        }
    }
    function start(action) {
        if(active||Date.now()<s.waitUntil)throw Error('이미 실행 중이거나 접근 제한 대기 중입니다.')
        if(action==='start'){
            if(s.started&&!s.finished)throw Error('진행 중인 작업이 있습니다.')
            if(s.started)fs.copyFileSync(file,path.join(folder,'catalog-'+s.started+'.json'))
            s={...empty(),started:Date.now()}
        }else if(action==='resume'){
            if(!s.started||s.finished)throw Error('이어갈 수집이 없습니다.')
        }else if(action==='retry'){
            if(!s.finished||!s.failures.length)throw Error('재시도할 분류가 없습니다.')
            s.queue=s.failures.map(({retry,reason,...task})=>task)
            s.failures=[];s.finished=0
        }else throw Error('알 수 없는 요청입니다.')
        s.message='';stopping=false
        save()
        active=true
        return processQueue()
    }
    return {start,pause:()=>{stopping=true},status:()=>summary(s,active),items:()=>Object.values(s.items)}
}
module.exports={collector,summary,combine,empty,classify,guestSession,Restricted,reconcile}
