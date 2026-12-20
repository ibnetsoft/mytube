import type {CommerceProduct} from './commerceCatalog'

// Product families are local labels, never invented marketplace category IDs.
const FAMILIES=[
    {id:'phone_case',name:'휴대폰 케이스·보호용품',words:['휴대폰 케이스','폰케이스','스마트폰 케이스','아이폰 케이스','갤럭시 케이스','phone case','보호필름'],exclude:[]},
    {id:'laptop_bag',name:'노트북 파우치·가방',words:['노트북 파우치','노트북가방','노트북 가방','laptop sleeve'],exclude:[]},
    {id:'tshirt',name:'의류 · 티셔츠',words:['티셔츠','반팔티','반소매','긴팔티','크루넥t','t-shirt','tshirt','tee shirt'],exclude:['케이스','프린터','인형옷','옷걸이']},
    {id:'shirt',name:'의류 · 셔츠·블라우스',words:['셔츠','블라우스','와이셔츠','blouse'],exclude:['티셔츠','t-shirt','인형옷']},
    {id:'hoodie',name:'의류 · 후드·맨투맨',words:['후드티','후드 티','후드집업','맨투맨','스웨트셔츠','sweatshirt','hoodie'],exclude:['인형옷']},
    {id:'knit',name:'의류 · 니트·가디건',words:['니트','가디건','스웨터','카디건','cardigan','sweater'],exclude:['인형옷','니트백']},
    {id:'outerwear',name:'의류 · 아우터',words:['자켓','재킷','코트','패딩','바람막이','블레이저','jacket'],exclude:['네일','케이스','코팅','옷걸이']},
    {id:'pants',name:'의류 · 바지',words:['바지','슬랙스','청바지','레깅스','pants','jeans'],exclude:['옷걸이','인형옷']},
    {id:'dress',name:'의류 · 원피스',words:['원피스','드레스','dress'],exclude:['만화','피규어','퍼즐','캐릭터','인형']},
    {id:'skirt',name:'의류 · 치마',words:['치마','스커트','skirt'],exclude:['인형옷']},
    {id:'shoes',name:'신발',words:['운동화','스니커즈','구두','샌들','슬리퍼','sneakers'],exclude:['장식','키링','깔창']},
    {id:'bag',name:'가방·파우치',words:['가방','백팩','토트백','크로스백','파우치','backpack'],exclude:['노트북','지퍼 부자재']},
    {id:'skin',name:'화장품 · 기초·스킨케어',words:['세럼','에센스','토너','스킨케어','선크림','로션','수분크림','앰플','serum','sunscreen'],exclude:['펌프 용기','공병']},
    {id:'makeup',name:'화장품 · 메이크업',words:['립스틱','립틴트','파운데이션','쿠션팩트','마스카라','아이섀도','lipstick'],exclude:['공병','케이스만']},
    {id:'haircare',name:'미용 · 헤어케어',words:['샴푸','트리트먼트','컨디셔너','헤어오일','shampoo'],exclude:['펌프 용기','공병']},
    {id:'earphones',name:'전자기기 · 이어폰·헤드폰',words:['이어폰','헤드폰','헤드셋','earbuds','headphones'],exclude:['케이스','이어팁','거치대','파우치']},
    {id:'laptop',name:'전자기기 · 노트북',words:['노트북','laptop','맥북'],exclude:['파우치','가방','케이스','거치대','필름','스티커','충전기']},
    {id:'charger',name:'전자기기 · 충전기·케이블',words:['충전기','충전케이블','충전 케이블','usb 케이블','보조배터리','charger'],exclude:['케이스']},
    {id:'cookware',name:'주방 · 조리도구',words:['프라이팬','후라이팬','냄비','도마','조리도구','국자','frying pan'],exclude:['장난감','미니어처']},
    {id:'storage',name:'생활 · 수납·정리',words:['수납함','정리함','수납박스','서랍장','옷걸이','수납 바구니'],exclude:[]},
    {id:'lighting',name:'생활 · 조명',words:['무드등','스탠드 조명','탁상등','전구','led 조명'],exclude:[]},
    {id:'pet',name:'반려동물 용품',words:['반려견','반려묘','강아지','고양이','애견','애묘'],exclude:['캐릭터','프린트','무늬','인형']},
    {id:'toy',name:'완구·취미',words:['피규어','블록 완구','장난감','퍼즐','인형','보드게임'],exclude:[]},
    {id:'food',name:'식품',words:['원두','커피콩','견과','과자','라면','즉석밥','올리브오일'],exclude:['모형','장난감']},
    {id:'supplement',name:'건강 관련 식품',words:['비타민','유산균','영양제','오메가3','프로바이오틱스'],exclude:[]},
] as const
const normalized=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s_\-/·]+/g,' ').trim()
function has(s:string,word:string){const w=normalized(word);return /^[a-z0-9 ]+$/.test(w)?(' '+s+' ').includes(' '+w+' '):s.replace(/\s/g,'').includes(w.replace(/\s/g,''))}
export function classifyCommerceProduct(product:Pick<CommerceProduct,'name'|'category'|'description'|'facts'>){
    const title=normalized(product.name),category=normalized(product.category),body=normalized(product.description.slice(0,4000)+' '+product.facts.map(f=>f.field+' '+f.value).join(' ').slice(0,3000))
    const ranked=FAMILIES.map(f=>{const evidence=f.words.filter(w=>has(title,w)||has(category,w)||has(body,w));const score=f.exclude.some(w=>has(title,w)||has(category,w))?0:evidence.reduce((sum,w)=>sum+(has(title,w)?6:0)+(has(category,w)?5:0)+(has(body,w)?1:0),0);return{id:f.id,name:f.name,score,evidence}}).filter(f=>f.score>0).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id))
    const first=ranked[0],strong=!!first&&first.score>=5&&(ranked.length===1||first.score-ranked[1].score>=3)
    const explicit=category+' '+title,men=/남성|남자|맨즈|\bmen\b/.test(explicit),women=/여성|여자|우먼|\bwomen\b/.test(explicit),gender=/남녀공용|유니섹스|unisex/.test(explicit)?'unisex':men&&!women?'men':women&&!men?'women':'unspecified'
    return{contract:'commerce_category_classification/v1',family:strong?{id:first.id,name:first.name}:null,state:strong?'classified':first?'review_required':'insufficient_information',gender,evidence:first?.evidence||[],alternatives:ranked.slice(0,4),method:'source_keyword_rules_v1'}
}
export type CommerceClassification=ReturnType<typeof classifyCommerceProduct>
export type OfficialLeaf={id:string;name:string;wholeCategoryName?:string;last:boolean}
export function rankNaverCategories(product:CommerceProduct,leaves:OfficialLeaf[]){
    const family=classifyCommerceProduct(product),title=normalized(product.name),category=normalized(product.category),synonyms=FAMILIES.find(f=>f.id===family.family?.id)?.words||[],words=[...new Set([...family.evidence,...synonyms,...category.split(' '),...title.split(' ')].filter(w=>w.length>=2))]
    return leaves.filter(c=>c.last===true&&/^\d{1,20}$/.test(c.id)).map(c=>{
        const leaf=normalized(c.name),path=normalized(c.wholeCategoryName||c.name),terms=words.filter(w=>has(path,w)),genderConflict=family.gender==='men'&&/여성|여자/.test(path)||family.gender==='women'&&/남성|남자/.test(path)
        const score=genderConflict?0:terms.reduce((n,w)=>n+(has(leaf,w)?10:3),0)+(family.gender==='men'&&/남성|남자/.test(path)||family.gender==='women'&&/여성|여자/.test(path)?4:0)
        return{id:c.id,name:c.name,path:c.wholeCategoryName||c.name,score,evidence:terms,source:'naver_official_categories' as const}
    }).filter(c=>c.score>=3).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).slice(0,5)
}
