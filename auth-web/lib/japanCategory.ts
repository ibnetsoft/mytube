export function japanCategory(value:string){
    const fail=():never=>{throw Error('일본 아마존의 카테고리 주소를 입력하세요. node 또는 rh=n 번호가 필요합니다.')}
    if(typeof value!=='string'||value.length>4096||/[\s\\]/.test(value.trim()))fail()
    let u:URL
    try{u=new URL(value.trim())}catch{return fail()}
    if(u.protocol!=='https:'||! /^(?:www\.|m\.)?amazon\.co\.jp$/.test(u.hostname)||u.username||u.password||u.port||
        !/^\/(?:[^/]+\/)?(?:s|b|gp\/browse\.html)(?:\/ref=[^/]*)?\/?$/.test(u.pathname)||/\/(?:dp|product)\//i.test(u.pathname))fail()
    const q=u.searchParams
    if(q.getAll('node').length>1||q.getAll('rh').length>1||q.get('k'))fail()
    const nodes=(q.get('rh')||'').split(',').filter(v=>/^n:\d+$/.test(v)).map(v=>v.slice(2))
    const node=nodes.pop()||q.get('node')||q.get('bbn')||''
    if(!/^[1-9]\d{0,17}$/.test(node))fail()
    return {node,url:'https://www.amazon.co.jp/s?node='+node}
}
export const japanDefaults={fx:0,shipping:0,fee:6,margin:20,minProfit:0,minYen:0,maxYen:0,rating:0,reviews:0,exclude:''}
export type JapanRules=typeof japanDefaults
export function japanRules(r:JapanRules){
    for(const [key,max] of Object.entries({fx:100,shipping:100000000,fee:99,margin:99,minProfit:100000000,minYen:99999999,maxYen:99999999,rating:5,reviews:100000000})){
        const n=r?.[key as keyof JapanRules]
        if(typeof n!=='number'||!Number.isFinite(n)||n<0||n>max||(!['fx','fee','margin','rating'].includes(key)&&!Number.isInteger(n)))throw Error('가격·필터 입력값을 확인하세요.')
    }
    if(!r.fx||r.fee+r.margin>=100||r.maxYen&&r.maxYen<r.minYen||typeof r.exclude!=='string'||r.exclude.length>500)throw Error('엔화 환율, 가격 범위와 수수료·마진 합계(100% 미만)를 확인하세요.')
    return r
}
export function japanPrice(yen:number,r:JapanRules){
    const cost=Math.ceil(yen*r.fx)+r.shipping
    const price=Math.ceil(Math.max(cost/(1-(r.fee+r.margin)/100),(cost+r.minProfit)/(1-r.fee/100))/100)*100
    return{price,profit:price-cost-Math.ceil(price*r.fee/100)}
}
export type JapanRow={asin:string;title:string;image:string;yen:number;brand:string;rating:number;reviews:number;stock:number|null;ko:string;description:string;model:string}
export function japanExclusion(x:JapanRow,r:JapanRules){
    if(!/^[A-Z0-9]{10}$/.test(x.asin)||!x.title||x.title.length>500||!/^https:\/\//i.test(x.image))return '기본 정보 누락'
    if(!Number.isSafeInteger(x.yen)||x.yen<=0||x.yen>99999999||japanPrice(x.yen,r).price>999999990)return '가격 확인 필요'
    if(x.stock===0)return '품절'
    if(x.yen<r.minYen||r.maxYen&&x.yen>r.maxYen||x.rating<r.rating||x.reviews<r.reviews)return '검색 조건'
    const value=[x.title,x.brand,x.ko].join(' ').normalize('NFKC').toLowerCase()
    if(/医薬|薬品|医療|サプリ|健康食品|化粧品|たばこ|タバコ|酒類|ビール|ベビー|子供|乳幼児|電池|バッテリ|充電器|中古|アダルト|模造刀|의약|의료|건강식품|화장품|담배|주류|아동|유아|배터리|충전기|중고/.test(value))return '규제·주의 후보'
    if(r.exclude.normalize('NFKC').toLowerCase().split(',').some(s=>s.trim()&&value.includes(s.trim())))return '제외 단어'
    return ''
}
export function japanPage(data:any,page:number,r:JapanRules){
    japanRules(r)
    if(data?.request_info?.success===false||!Array.isArray(data?.category_results)||data.category_results.length>200||
        data.pagination?.current_page!=null&&Number(data.pagination.current_page)!==page)throw Error('카테고리 응답과 페이지 번호를 확인하세요.')
    const rows:JapanRow[]=[],skips:Record<string,number>={},seen=new Set<string>()
    const num=(n:unknown,max:number)=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=max?n:0
    const str=(v:unknown)=>typeof v==='string'?v.trim():''
    for(const i of data.category_results){
        const row:JapanRow={asin:str(i?.asin).toUpperCase(),title:str(i?.title),image:str(i?.image),brand:str(i?.brand).slice(0,160),
            yen:i?.price?.currency==='JPY'?i.price.value:0,rating:num(i?.rating,5),reviews:Math.floor(num(i?.ratings_total,1e8)),
            stock:i?.in_stock===false||i?.availability?.type==='out_of_stock'||/在庫切れ|在庫なし|out of stock/i.test(str(i?.availability?.raw)||str(i?.availability))?0:
                Number.isSafeInteger(i?.stock)&&i.stock>=0&&i.stock<=99999999?i.stock:null,
            ko:str(i?.title_ko).slice(0,100),description:str(i?.description_ko).slice(0,1500),model:str(i?.model).slice(0,50)}
        const why=i?.sponsored||i?.is_sponsored?'광고':seen.has(row.asin)?'중복':japanExclusion(row,r)
        if(why){skips[why]=(skips[why]||0)+1;continue}
        seen.add(row.asin);rows.push(row)
    }
    const total=Number(data.pagination?.total_pages)
    return{rows,skips,total:Number.isSafeInteger(total)&&total>=page?total:null,received:data.category_results.length}
}
