import {categories,CatalogError,matchOffer,parseFeed,parsePage} from './costcoCatalog'
import {finish,itemKey,mergePage,priceQueue,type Book,type Scan} from './costcoSourcing'
import {fetchPublicProduct,ProductReadError} from './shoppingProductSource'
import {setTimeout as wait} from 'node:timers/promises'

export type Access={telegram?:import('./costcoTelegram').TelegramAccess;feed?:string;id?:string;secret?:string}
export type Schedule={source:string;interval:number;next:number;retry:number;message:string}
const hour=3600000
const origin='https://www.costco.co.kr'

export async function lookup(name:string,access:Access){
    const url=new URL('https://openapi.naver.com/v1/search/shop.json')
    url.search=new URLSearchParams({query:name.slice(0,100),display:'50',sort:'sim',exclude:'used:rental:cbshop'}).toString()
    const r=await fetch(url,{headers:{'X-Naver-Client-Id':access.id!,'X-Naver-Client-Secret':access.secret!},
        cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)})
    if(!r.ok)throw new CatalogError('네이버 검색 응답 '+r.status+' · 키와 검색 권한, 한도를 확인하세요.')
    const data=await r.json()
    if(!Array.isArray(data.items))throw new CatalogError('네이버 검색 결과 형식 확인 필요')
    return matchOffer(name,data.items,Date.now())
}

async function read(url:string,feed=false){
    const result=await fetchPublicProduct(url,feed?'json':'page')
    if(!feed && new URL(result.source.final_url).origin!==origin)throw new CatalogError('상품 목록의 도메인이 변경되었습니다.')
    return result.raw.toString('utf8')
}
function newScan(source:string,started:number):Scan{
    return {started,source,queue:[],done:0,pending:{},errors:[],sameCategory:[]}
}
export async function collect(book:Book,plan:Schedule,access:Access,deadline:number,reader=read,sleep=wait){
    const now=Date.now()
    if(book.scan?.source!==plan.source)delete book.scan
    if(!book.scan&&now<plan.next)return false
    if(access.feed){
        const {rows,at}=parseFeed(await reader(access.feed,true),Date.now())
        if(book.source===plan.source&&book.feedTime&&at<=book.feedTime){
            if(at<book.feedTime)throw new CatalogError('이전 시각의 상품 피드입니다.')
            book.failed=false
            plan.next=now+plan.interval*hour
            return true
        }
        const scan=newScan(plan.source,now)
        for(const row of rows)scan.pending[itemKey(row.code)]=row
        scan.done=1
        finish(book,scan,at)
        book.feedTime=at
    }else{
        if(!book.scan){
            let home:string
            try{home=await reader(origin+'/')}catch(e){
                if(e instanceof ProductReadError&&['http_401','http_403','http_429'].includes(e.code))
                    throw new CatalogError('코스트코 접근 제한 · '+e.code+' · 6시간 후 다시 시도할 수 있습니다.')
                throw e
            }
            const queue=categories(home)
            book.scan={...newScan(plan.source,now),queue}
        }
        const scan=book.scan
        if(now-scan.started>24*hour){delete book.scan;throw new CatalogError('24시간을 초과한 수집은 다음 실행에서 처음부터 확인합니다.')}
        for(let n=0;n<35&&scan.queue.length&&Date.now()<deadline;n++){
            const page=scan.queue[0]
            await sleep(2000)
            try{
                const {rows,next}=parsePage(await reader(origin+page.path),page)
                mergePage(scan,rows,next)
            }catch(e){
                const code=e instanceof ProductReadError?e.code:''
                if(['http_401','http_403','http_429'].includes(code))throw new CatalogError('코스트코 접근 제한 · '+code+' · 6시간 후 다시 시도할 수 있습니다.')
                if(!page.retry){page.retry=1;break}
                scan.errors.push(page.path)
                scan.queue.shift()
                scan.sameCategory=[]
            }
        }
        if(scan.queue.length)return true
        if(!Object.keys(scan.pending).length||scan.errors.length>Math.max(5,scan.done/10)){
            delete book.scan
            throw new CatalogError('상품 목록 오류가 많아 기존 결과를 보존했습니다.')
        }
        finish(book,scan,Date.now())
        delete book.feedTime
    }
    plan.next=Date.now()+plan.interval*hour
    return true
}

export async function compare(book:Book,plan:Schedule,access:Access,deadline:number,search=lookup,sleep=wait){
    if(!access.id||!access.secret||book.source!==plan.source||!book.last||Date.now()-book.last>36*hour||book.failed||Date.now()<plan.retry)return false
    let changed=false
    for(const row of priceQueue(book,Date.now()).slice(0,75)){
        if(Date.now()>=deadline)break
        try{
            row.match=await search(row.name,access)
            row.checked=Date.now()
            changed=true
            await sleep(300)
        }catch(e){
            plan.message=e instanceof CatalogError?e.message:'네이버 검색 연결 실패'
            plan.retry=Date.now()+hour
            break
        }
    }
    return changed
}
