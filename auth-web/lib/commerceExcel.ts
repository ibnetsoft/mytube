import ExcelJS from 'exceljs'
import yauzl from 'yauzl'
import {createHash} from 'node:crypto'
import {commercePublicUrl,validatedCommerceProduct,type CommerceProduct} from './commerceCatalog'
import {domesticMarket,emptyDomesticListing,validatedDomesticListing,SHIPPING_FIELDS,type DomesticMarket,type DomesticListing} from './domesticMarketCatalog'
import {classifyCommerceProduct} from './commerceCategoryClassifier'
import {COMMERCE_EXCEL_VERSION,COMMERCE_EXCEL_LIMITS as L,COMMERCE_EXCEL_SHEETS as SHEETS} from './commerceExcelFormat'
import {emptyCoupangIdentity} from './coupangProductIdentity'

export type ExcelIssue={sheet:string;row:number;field:string;message:string}
export type ExcelPhoto={ref:string;url:string;sha256:string|null;role:string;variant_ids:string[]}
export type ExcelProductItem={external_id:string;product:CommerceProduct;photos:ExcelPhoto[];markets:{market:DomesticMarket;account_id:string|null;config:DomesticListing}[];errors:ExcelIssue[];warnings:string[];source_rows:{sheet:string;row:number}[];classification:ReturnType<typeof classifyCommerceProduct>}
const fail=(message:string):never=>{throw Error(message)}
export async function checkCommerceWorkbookZip(buffer:Buffer){
    if(buffer.length>L.fileBytes||buffer.length<4||buffer.readUInt32LE(0)!==0x04034b50)fail('3MB 이하의 XLSX 양식 파일을 선택하세요.')
    await new Promise<void>((resolve,reject)=>{yauzl.fromBuffer(buffer,{lazyEntries:true,validateEntrySizes:true,strictFileNames:true},(error,zip)=>{
        if(error||!zip){reject(Error('엑셀 압축 형식을 확인하세요.'));return}let size=0,count=0,rows=0,finished=false
        const stop=(e?:Error)=>{if(finished)return;finished=true;zip.close();e?reject(e):resolve()};zip.on('error',()=>stop(Error('엑셀 압축 파일이 손상됐습니다.')));zip.on('end',()=>stop())
        zip.on('entry',entry=>{
            if(++count>L.zipEntries||entry.generalPurposeBitFlag&1||entry.uncompressedSize>L.entryBytes||(size+=entry.uncompressedSize)>L.expandedBytes||/\.bin$|(^|\/)\.\.(\/|$)|^xl\/(media|embeddings)\//i.test(entry.fileName)){stop(Error('엑셀 용량·시트 구조를 확인하세요. 매크로·첨부 파일은 지원하지 않습니다.'));return}
            if(entry.fileName.endsWith('/')){zip.readEntry();return}
            if(!/\.(xml|rels)$/.test(entry.fileName)&&entry.fileName!=='[Content_Types].xml'){stop(Error('사진은 사진 시트의 URL로 입력하세요.'));return}
            zip.openReadStream(entry,(err,stream)=>{if(err||!stream){stop(Error('엑셀 항목을 읽지 못했습니다.'));return}const chunks:Buffer[]=[];let actual=0
                stream.on('data',(chunk:Buffer)=>{actual+=chunk.length;if(actual>L.entryBytes){stream.destroy();stop(Error('엑셀 압축 해제 용량을 초과했습니다.'))}else chunks.push(chunk)})
                stream.on('error',()=>stop(Error('엑셀 항목 크기가 일치하지 않습니다.')))
                stream.on('end',()=>{if(finished)return;const xml=Buffer.concat(chunks).toString('utf8');if(/<!DOCTYPE|<!ENTITY/i.test(xml)){stop(Error('지원하지 않는 XML 선언입니다.'));return}
                    if(/^xl\/worksheets\/sheet\d+\.xml$/.test(entry.fileName)){
                        // Reject sparse dimensions/merged ranges before ExcelJS allocates rows.
                        const column=(s:string)=>[...s].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)
                        if(/<mergeCell\b/.test(xml)||[...xml.matchAll(/<row\b[^>]*\br=["'](\d+)["']/g)].some(m=>Number(m[1])>L.totalRows+1)||[...xml.matchAll(/<c\b[^>]*\br=["']([A-Z]+)\d+["']/g)].some(m=>column(m[1])>64)||[...xml.matchAll(/<col\b[^>]*\bmax=["'](\d+)["']/g)].some(m=>Number(m[1])>64)){stop(Error('병합 셀이나 지나치게 큰 행·열 범위는 지원하지 않습니다. 전용 양식을 사용하세요.'));return}
                        rows+=(xml.match(/<row(?:\s|>)/g)||[]).length;if(rows>L.totalRows){stop(Error('엑셀 전체 행은 6000행 이하로 입력하세요.'));return}
                    }
                    zip.readEntry()
                })
            })
        });zip.readEntry()
    })})
}
function scalar(cell:ExcelJS.Cell,identifier=false):string{const v=cell.value;if(v==null)return'';if(typeof v==='string')return v.trim();if(typeof v==='number'&&Number.isFinite(v)){if(identifier)fail('관리번호·SKU·옵션ID는 텍스트 셀로 입력하세요.');return String(v)}if(typeof v==='boolean')return v?'true':'false';if(typeof v==='object'&&'richText'in v)return v.richText.map(t=>t.text).join('').trim();if(typeof v==='object'&&'hyperlink'in v&&v.text===v.hyperlink)return v.text.trim();return fail('수식·날짜·숨겨진 링크 대신 실제 텍스트 값을 입력하세요.')}
type Row={sheet:keyof typeof SHEETS;row:number;v:Record<string,string>;issues:ExcelIssue[]}
const aliases:Record<string,DomesticMarket>={'네이버':'naver','스마트스토어':'naver','네이버 스마트스토어':'naver','naver':'naver','쿠팡':'coupang','coupang':'coupang','G마켓':'gmarket','gmarket':'gmarket','지마켓':'gmarket','11번가':'elevenst','elevenst':'elevenst'}
const wear:Record<string,string>={'제품 소재':'material','소재':'material','색상':'color','치수':'size','사이즈':'size','제조자':'manufacturer','제조자·수입자':'manufacturer','세탁·취급 주의사항':'caution','취급주의사항':'caution','제조연월':'packDateText','품질보증기준':'warrantyPolicy','AS책임자':'afterServiceDirector','A/S 책임자·연락처':'afterServiceDirector'}
Object.setPrototypeOf(aliases,null);Object.setPrototypeOf(wear,null)
export async function parseCommerceWorkbook(buffer:Buffer){
    await checkCommerceWorkbookZip(buffer);const wb=new ExcelJS.Workbook();await wb.xlsx.load(new Uint8Array(buffer) as any)
    for(const name of ['상품','옵션'])if(!wb.getWorksheet(name))fail(name+' 시트가 필요합니다. 전용 양식을 다운로드하세요.')
    const rows:Row[]=[],global_errors:ExcelIssue[]=[];let rowCount=0
    for(const ws of wb.worksheets){if(ws.name==='안내')continue;if(!Object.hasOwn(SHEETS,ws.name))fail('지원하지 않는 시트: '+ws.name);const sheet=ws.name as keyof typeof SHEETS,headers=SHEETS[sheet],provided=ws.getRow(1)
        if(provided.cellCount>headers.length)fail(sheet+' 시트에 지원하지 않는 열이 있습니다.')
        headers.forEach((h,i)=>{if(scalar(provided.getCell(i+1))!==h)fail(sheet+' 시트 '+(i+1)+'열은 '+h+'이어야 합니다.')})
        ws.eachRow((r,n)=>{if(n===1||r.actualCellCount===0)return;if(++rowCount>L.totalRows)fail('행 수 제한을 초과했습니다.');const v:Record<string,string>={},issues:ExcelIssue[]=[]
            if(r.cellCount>headers.length)issues.push({sheet,row:n,field:'열',message:'양식에 없는 열의 값이 있습니다.'})
            headers.forEach((h,i)=>{try{const value=scalar(r.getCell(i+1),['상품관리번호','옵션ID','SKU','사진ID','근거ID','AS연락처','판매자계정ID','GTIN','MPN','브랜드ID'].includes(h));if(value.length>12000)throw Error('셀은 12000자 이하로 입력하세요.');v[h]=value}catch(e){v[h]='';issues.push({sheet,row:n,field:h,message:(e as Error).message})}})
            if(Object.values(v).some(Boolean)||issues.length)rows.push({sheet,row:n,v,issues})
        })
    }
    const main=rows.filter(r=>r.sheet==='상품');if(!main.length||main.length>L.products)fail('한 번에 상품 1~100개를 입력하세요.')
    if(rows.filter(r=>r.sheet==='옵션').length>L.variants||rows.filter(r=>r.sheet==='사진').length>L.photos)fail('옵션은 500개, 사진은 400개 이하로 입력하세요.')
    const ids=new Set(main.map(r=>r.v.상품관리번호));for(const r of rows)if(!ids.has(r.v.상품관리번호)&&!(r.v.상품관리번호==='*'&&['마켓','배송','고시','옵션매핑'].includes(r.sheet)))global_errors.push({sheet:r.sheet,row:r.row,field:'상품관리번호',message:'상품 시트에 없는 관리번호입니다.'})
    const settings=new Set<string>();for(const r of rows.filter(r=>['마켓','배송','고시','옵션매핑'].includes(r.sheet))){
        const market=aliases[r.v.마켓];if(!market){global_errors.push({sheet:r.sheet,row:r.row,field:'마켓',message:'지원하는 마켓 이름을 입력하세요.'});continue}
        const key=[r.v.상품관리번호,market,r.sheet,r.v.항목||r.v.상품옵션명||''].join('|');if(settings.has(key))global_errors.push({sheet:r.sheet,row:r.row,field:'항목',message:'같은 범위의 마켓 설정·항목이 중복됩니다.'});settings.add(key)
        if(r.sheet!=='마켓'&&!rows.some(x=>x.sheet==='마켓'&&aliases[x.v.마켓]===market&&(x.v.상품관리번호===r.v.상품관리번호||x.v.상품관리번호==='*'||r.v.상품관리번호==='*')))global_errors.push({sheet:r.sheet,row:r.row,field:'마켓',message:'마켓 시트에 이 설정을 적용할 마켓 행이 없습니다.'})
    }
    const items:ExcelProductItem[]=main.map(r=>{
        const errors=[...r.issues],warnings:string[]=[],related=rows.filter(x=>x.v.상품관리번호===r.v.상품관리번호&&x.sheet!=='상품');for(const x of related)errors.push(...x.issues)
        const add=(x:Row,field:string,message:string)=>errors.push({sheet:x.sheet,row:x.row,field,message}),safe=<T,>(x:Row,field:string,fn:()=>T,fallback:T)=>{try{return fn()}catch(e){add(x,field,(e as Error).message);return fallback}}
        if(main.filter(x=>x.v.상품관리번호===r.v.상품관리번호).length>1)add(r,'상품관리번호','중복된 상품 관리번호입니다.')
        const variants=related.filter(x=>x.sheet==='옵션').map(x=>({id:x.v.옵션ID,sku:x.v.SKU,options:[1,2,3].filter(n=>x.v['옵션명'+n]||x.v['옵션값'+n]).map(n=>({name:x.v['옵션명'+n],value:x.v['옵션값'+n]})),price:x.v.판매가||null,currency:x.v.판매가?x.v.통화||'KRW':null,stock:x.v.재고===''?null:/^\d{1,10}$/.test(x.v.재고)?Number(x.v.재고):NaN}))
        const photos=related.filter(x=>x.sheet==='사진').map((x,i)=>{
            const url=safe(x,'사진URL',()=>commercePublicUrl(x.v.사진URL),x.v.사진URL),ids=x.v.옵션ID목록.split(/[;,]/).map(s=>s.trim()).filter(Boolean),sha=x.v.원본SHA256.toLowerCase()
            if(sha&&!/^[a-f0-9]{64}$/.test(sha))add(x,'원본SHA256','해시는 64자리 16진수이거나 비워 두어야 합니다.')
            if(!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!variants.some(v=>v.id===id)))add(x,'옵션ID목록','사진을 실제 옵션 ID에 연결하세요.')
            return{ref:x.v.사진ID||'photo-'+(i+1),url,sha256:sha||null,role:x.v.사진구도||'front',variant_ids:ids}
        })
        if(new Set(photos.map(p=>p.ref)).size!==photos.length)add(r,'사진ID','같은 상품의 사진 ID가 중복됩니다.')
        if(photos.length>32)add(r,'사진','상품당 사진은 최대 32개입니다.')
        for(const x of related.filter(x=>x.sheet==='옵션'))if(rows.some(y=>y.sheet==='옵션'&&y.v.SKU&&y.v.SKU===x.v.SKU&&y.v.상품관리번호!==x.v.상품관리번호))add(x,'SKU','다른 상품과 SKU가 중복됩니다.')
        const facts=related.filter(x=>x.sheet==='근거').map((x,i)=>({id:x.v.근거ID||'fact-'+(i+1),field:x.v.항목,value:x.v.값,source:x.v.출처||r.v.출처URL||'seller_excel:import'}))
        const raw={contract:'commerce_product/v1',external_id:r.v.상품관리번호,name:r.v.상품명,brand:r.v.브랜드,category:r.v.상품분류,description:r.v.상세설명,facts,variants,assets:[]}
        const product=safe(r,'상품·옵션',()=>validatedCommerceProduct(raw),raw as CommerceProduct)
        if(!photos.length)warnings.push('원본 사진 없음: 상품원장은 저장할 수 있지만 마켓 게시 전 보완이 필요합니다.')
        if(variants.some(v=>!v.price||v.stock===null))warnings.push('판매가·재고 누락: 마켓 게시 전 보완이 필요합니다.')
        const marketRows=[...rows.filter(x=>x.sheet==='마켓'&&x.v.상품관리번호==='*'),...related.filter(x=>x.sheet==='마켓')],marketMap=new Map<DomesticMarket,Row>()
        for(const x of marketRows){const m=aliases[x.v.마켓];if(!m){add(x,'마켓','네이버·쿠팡·G마켓·11번가 중 하나를 입력하세요.');continue}if(marketMap.has(m)&&marketMap.get(m)!.v.상품관리번호===x.v.상품관리번호)add(x,'마켓','동일 상품·마켓 행이 중복됩니다.');marketMap.set(m,x)}
        const markets=[...marketMap.entries()].map(([market,x])=>{
            const config=emptyDomesticListing(market,x.v.판매상품명||product.name);Object.assign(config,{category_id:x.v.카테고리번호,manufacturer:x.v.제조자,origin:x.v.원산지,as_phone:x.v.AS연락처,as_description:x.v.AS안내,notice_type:x.v.고시유형||config.notice_type,certification_required:['대상','true','예'].includes(x.v.인증대상)?true:['대상아님','false','아니오'].includes(x.v.인증대상)?false:null,sale_policy_confirmed:['확인','true','예'].includes(x.v.일반판매조건)})
            const applicable=(sheet:string)=>[...rows.filter(y=>y.sheet===sheet&&y.v.상품관리번호==='*'&&aliases[y.v.마켓]===market),...related.filter(y=>y.sheet===sheet&&aliases[y.v.마켓]===market)]
            for(const y of applicable('배송')){const key=SHIPPING_FIELDS[market].find(f=>f.key===y.v.항목||f.label===y.v.항목)?.key;if(!key)add(y,'항목','이 마켓에서 지원하는 배송 항목을 입력하세요.');else config.shipping[key]=y.v.값}
            const notices=new Map<string,string>();for(const y of applicable('고시'))notices.set(market==='naver'?wear[y.v.항목]||y.v.항목:y.v.항목,y.v.값);config.notices=[...notices].map(([name,value])=>({name,value}))
            for(const y of applicable('옵션매핑'))config.option_names[y.v.상품옵션명]=y.v.마켓옵션명
            if(market==='coupang'){
                const codes=related.filter(y=>y.sheet==='쿠팡식별');if(codes.length){const c=emptyCoupangIdentity(),first=codes[0].v;c.brand_mode=first.브랜드구분==='브랜드'?'named':first.브랜드구분==='무브랜드'?'unbranded':'unconfirmed';c.brand_id=first.브랜드ID;c.brand_name=first.브랜드명;c.confirmed=['확인','true','예'].includes(first.상품일치확인)
                    for(const y of codes){if(['브랜드구분','브랜드ID','브랜드명','상품일치확인'].some(k=>y.v[k]!==first[k]))add(y,'브랜드','같은 상품의 브랜드 설정을 통일하세요.');if(y.v.옵션ID==='*'){if(y.v.GTIN||y.v.MPN)add(y,'옵션ID','식별코드는 실제 옵션 ID별로 입력하세요.')}else{if(!variants.some(v=>v.id===y.v.옵션ID))add(y,'옵션ID','원장에 없는 옵션 ID입니다.');c.identifiers.push({variant_id:y.v.옵션ID,gtin:y.v.GTIN,mpn:y.v.MPN})}}config.coupang=c}
            }
            const value=safe(x,'마켓 설정',()=>validatedDomesticListing(config),config);return{market,account_id:x.v.판매자계정ID||null,config:value}
        })
        return{external_id:product.external_id,product,photos,markets,errors,warnings,source_rows:[{sheet:r.sheet,row:r.row},...related.map(x=>({sheet:x.sheet,row:x.row}))],classification:classifyCommerceProduct(product)}
    })
    // Invalid common rows must never silently disappear from all product previews.
    for(const r of rows.filter(r=>r.sheet==='쿠팡식별'))if(!rows.some(x=>x.sheet==='마켓'&&aliases[x.v.마켓]==='coupang'&&(x.v.상품관리번호===r.v.상품관리번호||x.v.상품관리번호==='*')))global_errors.push({sheet:r.sheet,row:r.row,field:'마켓',message:'마켓 시트에 쿠팡 행이 필요합니다.'})
    for(const r of rows.filter(r=>r.v.상품관리번호==='*'))global_errors.push(...r.issues)
    return{contract:COMMERCE_EXCEL_VERSION,file_sha256:createHash('sha256').update(buffer).digest('hex'),items,global_errors,rows:rowCount}
}
export async function commerceExcelTemplate(){
    const wb=new ExcelJS.Workbook();wb.creator='AIR Studio';const info=wb.addWorksheet('안내');info.columns=[{header:'항목',key:'name',width:25},{header:'설명',key:'value',width:110}]
    for(const pair of [['양식 버전',COMMERCE_EXCEL_VERSION],['등록 단계','파일 검토 → 선택 상품원장 저장 → 마켓별 요약 확인 → 선택 판매글 접수. 음성·영상 생성 없음.'],['제한','XLSX 3MB / 상품100개 / 옵션500개 / 사진400개 / 전체6000행'],['식별자','상품관리번호·옵션ID·SKU는 텍스트 셀을 사용하세요. 수식 대신 실제 값을 입력하세요.'],['사진','공개 JPG·PNG·WebP URL과 옵션ID를 입력하세요. SHA256을 비우면 실제 파일을 읽어 계산합니다.'],['마켓','네이버, 쿠팡, G마켓, 11번가. 판매자계정ID는 AIR 계정 목록의 ID입니다. 없으면 초안만 준비합니다.'],['공통 설정','마켓·배송·고시·옵션매핑 시트의 상품관리번호 * 는 모든 상품에 공통 적용합니다. 개별 상품 행이 우선합니다.'],['카테고리','상품분류는 상품군 힌트입니다. 카테고리번호를 비우면 연결 계정으로 자동 추천하고 모호한 결과는 검토 대상으로 남깁니다.'],['고시','네이버 의류: 제품 소재, 색상, 치수, 제조자, 취급주의사항, 제조연월, 품질보증기준, AS책임자'],['원본과 옵션','옵션ID목록은 black-m;black-l처럼 세미콜론으로 구분합니다. 사진 속 실제 옵션만 연결하세요.']])info.addRow({name:pair[0],value:pair[1]})
    info.addRow({name:'쿠팡식별',value:'선택 시트. 브랜드구분은 브랜드/무브랜드. 공식 브랜드ID·브랜드명과 실제 옵션별 GTIN/MPN을 텍스트로 입력합니다. 옵션ID * 는 브랜드 설정만 허용하며 식별코드를 전 옵션에 복사하지 않습니다. 상품일치확인은 확인. 공식 필수 유형은 전송 전 API로 다시 조회합니다.'})
    for(const[name,headers]of Object.entries(SHEETS)){const ws=wb.addWorksheet(name);ws.columns=headers.map(h=>({header:h,key:h,width:h==='상세설명'?60:Math.max(18,h.length*2+4),style:{numFmt:'@'}}));ws.views=[{state:'frozen',ySplit:1}];ws.autoFilter={from:{row:1,column:1},to:{row:1,column:headers.length}};ws.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};ws.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF087F6C'}}}
    info.getRow(1).font={bold:true};return Buffer.from(await wb.xlsx.writeBuffer())
}
