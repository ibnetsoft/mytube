// Server-only, bounded public reads. Never forward browser cookies or credentials.
import { lookup } from 'node:dns/promises'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { createHash } from 'node:crypto'
import { gunzipSync, inflateSync } from 'node:zlib'
import ipaddr from 'ipaddr.js'
import { loadBuffer, load } from 'cheerio'
import { recommendShopping, type ProductEvidence, type ShoppingProduct } from './shoppingShorts'
import { uniqloProduct } from './shoppingProductAdapters'

const MAX = 4 * 1024 * 1024
export class ProductReadError extends Error {
    constructor(message: string, readonly code = 'source_unavailable') { super(message); this.name = 'ProductReadError' }
}
export function publicIp(address: string) {
    try { const ip = ipaddr.parse(address); return ip.range() === 'unicast' && !(ip.kind() === 'ipv6' && (ip as ipaddr.IPv6).isIPv4MappedAddress()) } catch { return false }
}
export function publicProductUrl(value: unknown): URL {
    if (typeof value !== 'string' || !value || value.length > 2048 || /[\x00-\x20\x7f\\]/.test(value)) throw new ProductReadError('상품 페이지 URL 형식을 확인하세요.', 'invalid_url')
    let url: URL
    try { url = new URL(value) } catch { throw new ProductReadError('공개 HTTP/HTTPS 상품 페이지를 입력하세요.', 'invalid_url') }
    const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase()
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port ||
        /(^|\.)(localhost|local|internal)$/.test(host) || (ipaddr.isValid(host) && !publicIp(host))) throw new ProductReadError('공개 HTTP/HTTPS 상품 페이지만 분석할 수 있습니다.', 'blocked_address')
    url.hash = ''
    return url
}
export async function fetchPublicProduct(value: string, kind:'page'|'image'|'video'|'json'='page', travelPage=false) {
    const max=kind==='video'?64*1024*1024:MAX
    const requested = publicProductUrl(value), deadline = Date.now() + 25000
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 25000)
    const seen = new Set<string>()
    let url = requested
    try {
        for (let redirects = 0; redirects <= 4; redirects++) {
            if (travelPage && (url.origin!==requested.origin || url.pathname.replace(/\/$/,'')!==requested.pathname.replace(/\/$/,''))) throw new ProductReadError('다른 상품으로 이동했습니다. 최종 주소를 입력하세요.')
            if (seen.has(url.href) || Date.now() >= deadline) throw new ProductReadError('상품 페이지 이동이 반복되거나 응답 시간이 초과됐습니다.')
            seen.add(url.href)
            const host = url.hostname.replace(/^\[|\]$/g, '')
            const addresses = await Promise.race([lookup(host, { all: true, verbatim: true }), new Promise<never>((_, reject) => {
                if (controller.signal.aborted) reject(new ProductReadError('상품 페이지 응답 시간이 초과됐습니다.'))
                else controller.signal.addEventListener('abort', () => reject(new ProductReadError('상품 페이지 응답 시간이 초과됐습니다.')), { once: true })
            })])
            if (!addresses.length || addresses.some(a => !publicIp(a.address))) throw new ProductReadError('공개 인터넷 주소의 상품 페이지만 분석할 수 있습니다.', 'blocked_address')
            const pinned = addresses.find(a=>a.family===4) || addresses[0]
            const result = await new Promise<{ status: number; location?: string; raw: Buffer; type: string }>((resolve, reject) => {
                const req = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, {
                    agent: false, signal: controller.signal, family: pinned.family,
                    lookup: ((_name: string, options: { all?: boolean }, callback: (...args: any[]) => void) => options.all ? callback(null, [pinned]) : callback(null, pinned.address, pinned.family)) as any,
                    headers: { 'User-Agent': 'AIRStudioProductReader/1.0', Accept: travelPage?'*/*':kind==='json'?'application/json,text/javascript':kind==='video'?'video/mp4':kind==='image'?'image/jpeg,image/png,image/webp':'text/html,application/xhtml+xml', ...(travelPage?{'Accept-Language':'ko-KR,ko;q=0.9','Accept-Encoding':'gzip, deflate'}:{'Accept-Encoding':'identity'}) },
                }, res => {
                    const status = res.statusCode || 0, type = String(res.headers['content-type'] || '')
                    if ([301,302,303,307,308].includes(status)) { res.destroy(); resolve({ status, location: res.headers.location, raw: Buffer.alloc(0), type }); return }
                    if (status !== 200 || !(kind==='json'?/^(application\/json|text\/javascript|application\/javascript)(;|$)/i:kind==='video'?/^video\/mp4(;|$)/i:kind==='image'?/^image\/(jpeg|png|webp)(;|$)/i:/^(text\/html|application\/xhtml\+xml)(;|$)/i).test(type)) { res.destroy(); reject(new ProductReadError('상품 자료에 접근할 수 없습니다. 파일 또는 다른 공개 URL을 사용하세요.', `http_${status}`)); return }
                    if (Number(res.headers['content-length']) > max) { res.destroy(); reject(new ProductReadError('상품 페이지가 분석 용량 제한을 초과했습니다.')); return }
                    const chunks: Buffer[] = []; let size = 0
                    res.on('data', (chunk: Buffer) => { size += chunk.length; if (size > max) { res.destroy(new ProductReadError('상품 페이지가 분석 용량 제한을 초과했습니다.')); return } chunks.push(chunk) })
                    res.on('error', reject)
                    res.on('end', () => {
                        try {
                            let raw = Buffer.concat(chunks)
                            const encoding = String(res.headers['content-encoding'] || '').toLowerCase()
                            if (encoding === 'gzip') raw = gunzipSync(raw, { maxOutputLength: max })
                            else if (encoding === 'deflate') raw = inflateSync(raw, { maxOutputLength: max })
                            else if (encoding && encoding !== 'identity') throw new ProductReadError('상품 페이지 압축 형식을 지원하지 않습니다.')
                            resolve({ status, raw, type })
                        } catch { reject(new ProductReadError('상품 페이지 압축 또는 용량을 확인하지 못했습니다.')) }
                    })
                })
                req.on('error', reject); req.end()
            })
            if (result.location) {
                const next = publicProductUrl(new URL(result.location, url).href)
                if (url.protocol === 'https:' && next.protocol !== 'https:') throw new ProductReadError('상품 페이지가 안전하지 않은 주소로 이동했습니다.')
                url = next; continue
            }
            if (result.status !== 200) throw new ProductReadError('상품 페이지 이동 주소를 확인하지 못했습니다.')
            return { raw: result.raw, source: { requested_url: requested.href, final_url: url.href, fetched_at: new Date().toISOString(), sha256: createHash('sha256').update(result.raw).digest('hex'), acquisition: kind==='video'?'public_video_no_login':kind==='image'?'public_image_no_login':'public_html_no_login', content_type: result.type } }
        }
        throw new ProductReadError('상품 페이지 이동 횟수를 초과했습니다.')
    } catch(e) {
        if(e instanceof ProductReadError)throw e
        throw new ProductReadError('상품 페이지에 연결하지 못했습니다. 상품 설명을 직접 입력하거나 다른 공개 URL을 사용하세요.',String((e as any)?.code || 'connection_or_page').slice(0,60))
    } finally { clearTimeout(timer) }
}

export function extractShoppingProduct(raw: Buffer, finalUrl: string, providedDetails = '', contentType = '', commerce = false): ShoppingProduct {
    const charset = /charset=["\s']*([\w-]+)/i.exec(contentType)?.[1]
    const $ = loadBuffer(raw, { encoding: { defaultEncoding: 'utf-8', ...(charset ? { transportLayerEncodingLabel: charset } : {}) } }), candidates: any[] = []
    const text = (v: any, limit = 2400) => typeof v === 'string' || typeof v === 'number' ? load(String(v).replace(/<br\s*\/?>/gi,' ')).text().replace(/\s+/g, ' ').trim().slice(0, limit) : ''
    let adapted:ReturnType<typeof uniqloProduct>=null
    try{adapted=uniqloProduct($('script').slice(0,32).toArray().map(s=>$(s).text()),finalUrl)}catch{throw new ProductReadError('선택한 상품·색상 옵션의 공개 상세 데이터를 확인하지 못했습니다.')}
    const rows = (v: any) => Array.isArray(v) ? v : v == null ? [] : [v]
    function walk(v: any, depth = 0) {
        if (depth > 12 || !v) return
        if (Array.isArray(v)) { v.slice(0,100).forEach(x => walk(x, depth + 1)); return }
        if (typeof v !== 'object') return
        if (rows(v['@type']).some(t => ['Product', 'ProductGroup'].includes(String(t).split('/').pop()!))) { candidates.push(v); return }
        for (const key of ['@graph','mainEntity','item','itemListElement','itemOffered']) walk(v[key], depth+1)
    }
    $('script[type="application/ld+json"]').slice(0,32).each((_, el) => { const s = $(el).text(); if (s.length <= 600000) { try { walk(JSON.parse(s.replace(/^\uFEFF/, ''))) } catch { /* not JSON-LD */ } } })
    const key = (value: string) => { try { const u = new URL(value, finalUrl); for (const k of [...u.searchParams.keys()]) if (/^(utm_|ref$|ref_$|fbclid$|gclid$)/i.test(k)) u.searchParams.delete(k); u.hash=''; u.pathname=u.pathname.replace(/\/$/,''); return u.href } catch { return '' } }
    const matches = candidates.filter(p => [p.url,...rows(p.offers).map(o=>o?.url)].some(v => v && key(v) === key(finalUrl)))
    const unique = [...new Map((matches.length ? matches : candidates).map(p => [JSON.stringify(p),p])).values()]
    if (!adapted && unique.length > 1) throw new ProductReadError('여러 상품이 있는 페이지입니다. 단일 상품 상세 URL을 입력하세요.')
    const p = adapted?.product || unique[0] || {}, source=adapted?.source||'jsonld', meta = (name: string) => text($(`meta[property="${name}"],meta[name="${name}"]`).first().attr('content'))
    if (!unique.length && ($('input[type="password"],iframe[src*="recaptcha"]').length || /access denied|captcha|verify.{0,20}human|접근.{0,8}차단/i.test($('title').text()))) throw new ProductReadError('상품 페이지에 로그인 또는 접근 확인이 필요합니다. 공개 상품 자료를 사용하세요.')
    const evidence: ProductEvidence[] = []
    const add = (field: string, value: any, source: string) => { const v=text(value); if (v && evidence.length < 48) evidence.push({id:`fact-${evidence.length+1}`,field,value:v,source}) }
    const name = text(p.name) || meta('og:title')
    if (!name) throw new ProductReadError('상품명을 확인하지 못했습니다. 단일 상품 상세 URL을 입력하세요.')
    add('name', name, p.name ? `${source}:name` : 'meta:og:title')
    let description = text(p.description) || meta('og:description') || meta('description')
    if (/^smarter shopping,? better living!?\s*aliexpress\.com\.?$/i.test(description)) description = ''
    add('description', description, p.description ? `${source}:description` : 'meta:description')
    for (const field of ['category','sku','model','material','size','brand','color','weight','width','height','depth',...(commerce?['manufacturer','countryOfOrigin','productionDate','gtin14','gtin13','gtin12','gtin8','mpn']:[])]) for (const v of rows(p[field]).slice(0,6)) add(field, typeof v==='object' ? v?.name || v?.value : v, `${source}:${field}`)
    for (const prop of rows(p.additionalProperty).slice(0,20)) if (prop?.name && prop?.value != null) add('specification', `${text(prop.name)}: ${text(prop.value)} ${text(prop.unitText)}`, `${source}:additionalProperty`)
    const offers=rows(p.offers).filter(o=>o&&typeof o==='object')
    if(commerce&&offers.length===1){const o=offers[0];if(/^\d+(?:\.\d+)?$/.test(String(o.price??''))&&/^[A-Z]{3}$/.test(String(o.priceCurrency??''))){add('offer_price',o.price,`${source}:offers.price`);add('offer_currency',o.priceCurrency,`${source}:offers.priceCurrency`)}
        const qty=typeof o.inventoryLevel==='object'?o.inventoryLevel?.value:o.inventoryLevel;if(/^\d+$/.test(String(qty??''))&&Number.isSafeInteger(Number(qty)))add('source_stock',qty,`${source}:offers.inventoryLevel`)
        if(o.availability)add('availability',o.availability,`${source}:offers.availability`)
    }
    const extra = text(providedDetails,12000)
    for(let start=0;start<extra.length;start+=2400) evidence.push({ id:`provided-${start/2400+1}`,field:'provided_detail',value:extra.slice(start,start+2400),source:'user_submission:product_details_not_page_verified' })
    const images = new Set<string>()
    const image=(v:any)=>{const value=typeof v==='object'&&v ? v.contentUrl||v.url : v;if(typeof value!=='string'||!value.trim()||images.size>=12)return;try{images.add(publicProductUrl(new URL(value.trim(),finalUrl).href).href)}catch{/* unsupported image URL */}}
    for (const v of [...rows(p.image).slice(0,8),...(!adapted?[meta('og:image')]:[])]) image(v)
    if(!adapted)$('#prdDetail,#productDetail,#product-detail,.product-detail,[itemprop="description"]').slice(0,3).each((_,area)=>{$(area).find('img').slice(0,20).each((_,img)=>image($(img).attr('data-src')||$(img).attr('data-original')||$(img).attr('src')))})
    const unknown_fields = [!description && 'description',!images.size && 'images',!evidence.some(f=>f.field==='specification') && 'specifications'].filter(Boolean) as string[]
    return { name,evidence,images:[...images],unknown_fields,...(adapted?{selected_options:adapted.selected_options,shared_detail_images:adapted.shared_detail_images}:{}) }
}
export async function previewShoppingProduct(url: string, details = '') {
    const requested = publicProductUrl(url).href
    try {
        const page = await fetchPublicProduct(url), product = extractShoppingProduct(page.raw, page.source.final_url, details, page.source.content_type)
        return { source: page.source, plan: recommendShopping(product) }
    } catch(e) {
        if(!details.trim() || (e instanceof ProductReadError && e.code==='blocked_address'))throw e
        // Explicit supplied notes can stand alone, never masquerading as a read page.
        const clean=load(details).text().replace(/\s+/g,' ').trim().slice(0,12000)
        if(!clean)throw e
        const product:ShoppingProduct={name:clean.slice(0,160),evidence:[],images:[],unknown_fields:['product_page','images','specifications']}
        for(let start=0;start<clean.length;start+=2400)product.evidence.push({id:`provided-${start/2400+1}`,field:'provided_detail',value:clean.slice(start,start+2400),source:'user_submission:product_details_not_page_verified'})
        return {source:{requested_url:requested,final_url:null,fetched_at:null,provided_at:new Date().toISOString(),acquisition:'user_submission_only',sha256:createHash('sha256').update(clean).digest('hex'),sha256_scope:'user_provided_details'},plan:recommendShopping(product)}
    }
}
