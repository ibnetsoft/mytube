import {loadBuffer} from 'cheerio'
import {publicProductUrl,ProductReadError} from './shoppingProductSource'

export type ProductVideoCandidate={url:string;source:string}
export function productVideoCandidates(values:any[],base:string):ProductVideoCandidate[]{
    const result:ProductVideoCandidate[]=[]
    for(const row of values){const value=typeof row==='string'?row:row?.contentUrl||row?.embedUrl||row?.media_url||row?.videoUrl||row?.url;if(typeof value!=='string'||!value.trim())continue
        try{const url=publicProductUrl(new URL(value,base).href).href;if(!result.some(v=>v.url===url))result.push({url,source:typeof row?.source==='string'?row.source.slice(0,160):'product_video'})}catch{/* Invalid/private URLs are never fetched. */}
    }
    return result
}
export function pageProductVideos(raw:Buffer,base:string){
    const $=loadBuffer(raw),values:any[]=[]
    // Product section only. Exclude navigation, recommendations, reviews and site-wide ads.
    const areas=$('main,[itemtype$="/Product"],#product-detail,#productDetail,.product-detail,[id^="shopify-section-template"]').toArray()
    for(const area of areas){$(area).find('video').each((_,el)=>{const v=$(el);if(v.closest('[class*="recommend"],[id*="recommend"],[class*="review"],[id*="review"]').length)return;values.push({url:v.attr('src')||v.attr('data-src'),source:'product:video'});v.find('source').each((_,s)=>{values.push({url:$(s).attr('src')||$(s).attr('data-src'),source:'product:video:source'})})})}
    for(const area of areas)$(area).find('iframe[src]').each((_,el)=>{const u=$(el).attr('src');try{if(u&&/(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|vimeo\.com)$/.test(new URL(u,base).hostname))values.push({url:u,source:'product:embedded_video'})}catch{}})
    const walk=(v:any,depth=0)=>{if(!v||depth>8)return;if(Array.isArray(v)){v.slice(0,100).forEach(x=>walk(x,depth+1));return}if(typeof v!=='object')return;const types=Array.isArray(v['@type'])?v['@type']:[v['@type']];if(types.some((t:any)=>/^(Product|ProductGroup)$/.test(String(t)))){for(const x of Array.isArray(v.video)?v.video:[v.video])if(x)values.push(typeof x==='string'?{url:x,source:'product:jsonld:video'}:{...x,source:'product:jsonld:video'})}else if(v['@graph'])walk(v['@graph'],depth+1)}
    for(const key of ['og:video:secure_url','og:video:url','og:video']){const u=$(`meta[property="${key}"]`).attr('content');if(u)values.push({url:u,source:'product:og_video'})}
    $('script[type="application/ld+json"]').slice(0,32).each((_,el)=>{try{const s=$(el).text();if(s.length<2000000)walk(JSON.parse(s))}catch{}})
    return productVideoCandidates(values,base)
}
/** Bounded MP4 metadata; decoded frames are checked again by the production worker. */
export function sourceVideoInfo(bytes:Buffer){
    function boxes(start:number,end:number){const out:any[]=[];for(let p=start;p+8<=end;){let n=bytes.readUInt32BE(p),h=8;if(n===1){if(p+16>end)throw Error();n=Number(bytes.readBigUInt64BE(p+8));h=16}if(n===0)n=end-p;if(!Number.isSafeInteger(n)||n<h||p+n>end||out.length>10000)throw Error();out.push({type:bytes.toString('ascii',p+4,p+8),start:p+h,end:p+n});p+=n}return out}
    try{const top=boxes(0,bytes.length),moov=top.find(b=>b.type==='moov');if(!moov||!top.some(b=>b.type==='ftyp')||!top.some(b=>b.type==='mdat'&&b.end>b.start))throw Error()
        for(const track of boxes(moov.start,moov.end).filter(b=>b.type==='trak')){const children=boxes(track.start,track.end),tkhd=children.find(b=>b.type==='tkhd'),mdia=children.find(b=>b.type==='mdia');if(!tkhd||!mdia)continue;const media=boxes(mdia.start,mdia.end),hdlr=media.find(b=>b.type==='hdlr'),mdhd=media.find(b=>b.type==='mdhd');if(!hdlr||!mdhd||bytes.toString('ascii',hdlr.start+8,hdlr.start+12)!=='vide')continue;const version=bytes[mdhd.start],off=mdhd.start+(version===1?20:12),scale=bytes.readUInt32BE(off),duration=(version===1?Number(bytes.readBigUInt64BE(off+4)):bytes.readUInt32BE(off+4))/scale,width=bytes.readUInt32BE(tkhd.end-8)/65536,height=bytes.readUInt32BE(tkhd.end-4)/65536;if(!Number.isFinite(duration)||duration<.5||duration>600||!Number.isInteger(width)||!Number.isInteger(height)||Math.min(width,height)<128||width*height>32000000)throw Error();return{duration_seconds:duration,width,height}}
    }catch{}
    throw new ProductReadError('원본 영상의 실제 MP4·화면·길이를 확인하지 못했습니다.','source_video_invalid')
}
