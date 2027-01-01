import {randomBytes} from 'node:crypto'
import {coupangDisclosure,day,type ShopItem} from './shoppingOps'

const escapeText=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;")
const css=`
*{box-sizing:border-box}
body{margin:0;background:#f6f6f0;color:#183d33;font:16px/1.5 system-ui,"Malgun Gothic",sans-serif;word-break:keep-all;overflow-wrap:anywhere}
main{margin:auto;width:min(100%,650px);padding:28px 18px 48px}
header{display:flex;align-items:center;gap:15px;padding:10px 0 22px}
.logo{display:grid;place-items:center;background:#163f33;color:#d8f88d;width:58px;height:58px;flex:none;border-radius:21px;transform:rotate(-5deg)}
small{font-size:12px;font-weight:700;letter-spacing:.04em;color:#567066}
h1,h2,p{margin:0}
h1{font-size:clamp(24px,6vw,32px);letter-spacing:-.05em}
aside{font-size:13px;color:#385549;background:#e8eee3;border-radius:14px;padding:14px 16px;line-height:1.65}
aside b{margin-right:6px;color:#164735}
label{display:flex;align-items:center;gap:10px;background:white;border:1px solid #cedacf;padding:0 15px;border-radius:14px;margin-top:22px}
label:focus-within,a:focus-visible{outline:3px solid #599170}
input{width:100%;min-width:0;border:none;outline:0;background:transparent;font:inherit;padding:15px 0;color:#183d33}
.summary{font-size:14px;display:flex;justify-content:space-between;align-items:center;margin:20px 2px 12px}
article{background:white;border:1px solid #e2e7df;border-radius:19px;padding:19px;margin-bottom:12px}
.meta{display:flex;justify-content:space-between;align-items:center}
code{background:#e4f5bc;color:#24492d;font-size:14px;font-weight:bold;padding:4px 9px;border-radius:7px;letter-spacing:.035em}
time,footer{color:#627269;font-size:13px}
h2{font-size:19px;line-height:1.45;letter-spacing:-.035em;margin:12px 0 18px}
nav{display:flex;gap:9px;flex-wrap:wrap}
a{text-decoration:none;font-weight:700;font-size:15px;display:flex;align-items:center;justify-content:center;min-height:48px;gap:7px;padding:8px 12px;border-radius:12px}
a:first-child{background:#f0f3ee;color:#224d41;flex:1 0 auto}
a:last-child{background:#15523e;color:white;flex:2 0 auto}
a:hover{opacity:.88}
footer,p{text-align:center;margin:28px auto}
p{padding:30px 12px;color:#536b60}
[hidden]{display:none}
`
const icon=(d:string,w=20)=>`<svg aria-hidden="true" width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8">${d}</svg>`

// Standalone public HTML keeps the private studio shell, session and analytics off this page.
export function shopResponse(view:{name:string;items:ShopItem[]}|null,error=false){
    const nonce=randomBytes(16).toString('base64')
    const headers={
        'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store',
        'X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
        'Content-Security-Policy':`default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`
    }
    const title=view?escapeText(view.name):'상품 페이지'
    const head=`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} · 쇼츠 상품</title><style nonce="${nonce}">${css}</style></head><body><main>`
    if(!view)return new Response(head+'<p>'+(error?'잠시 후 다시 시도해 주세요.':'페이지를 찾을 수 없습니다.')+'</p></main></body></html>',{headers,status:error?503:404})
    const cards=view.items.map(p=>`<article>
        <div class="meta"><code>${escapeText(p.id)}</code><time>${day(p.published).replaceAll('-','. ')}</time></div>
        <h2>${escapeText(p.name)}</h2>
        <nav><a target="_blank" rel="noopener noreferrer" href="https://www.youtube.com/shorts/${escapeText(p.video)}">${icon('<path d="M6 4l13 8-13 8Z"/>',17)}쇼츠 보기</a>
        <a target="_blank" rel="sponsored nofollow noopener noreferrer" href="${escapeText(p.link)}">쿠팡에서 보기 ${icon('<path d="M6 18 18 6M7 6h11v11"/>',17)}</a></nav>
    </article>`).join('')
    return new Response(head+`<header><div class="logo">${icon('<path d="M4 7h16l1 14H3L4 7Zm5 2V6a3 3 0 0 1 6 0v3"/>',32)}</div>
    <div><small>쇼츠 속 상품</small><h1>${title}</h1></div></header>
    <aside><b>광고 · 제휴 안내</b> ${coupangDisclosure}</aside>
    ${cards?`<label>${icon('<circle cx="10" cy="10" r="7"/><path d="m16 16 5 5"/>')}<input type="search" aria-label="상품 검색" maxlength="100" placeholder="영상 속 상품번호 또는 상품명"></label>
    <div class="summary"><b aria-live="polite">상품 <span>${view.items.length}</span>개</b><small>최근 공개순</small></div>
    ${cards}<p hidden>일치하는 상품이 없습니다. 다른 번호나 이름으로 검색해 보세요.</p>
    <script nonce="${nonce}">
    const cards=Array.from(document.querySelectorAll('article'))
    const normal=s=>s.toLowerCase().replace(/\\s/g,'')
    document.querySelector('input').addEventListener('input',event=>{
        const q=normal(event.target.value)
        let total=0
        for(const card of cards){
            card.hidden=!['code','h2'].some(tag=>normal(card.querySelector(tag).textContent).includes(q))
            if(!card.hidden)total++
        }
        document.querySelector('span').textContent=total
        document.querySelector('p').hidden=total>0
    })
    </script>`:'<p>아직 공개된 상품이 없습니다.</p>'}
    <footer>가격과 재고는 쿠팡에서 확인해 주세요.</footer></main></body></html>`,{headers})
}
