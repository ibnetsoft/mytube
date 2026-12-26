import {readSelection} from '@/lib/videoCategoryStore'
import {NextResponse} from 'next/server'
import {requireStdUser} from '@/lib/stdWeb'
import {startShoppingProduction,shoppingProductions,controlShoppingProduction} from '@/lib/stdShoppingProduction'
export const dynamic='force-dynamic'
export const maxDuration=60
export async function GET(req:Request) {
    const auth=await requireStdUser(req);if(!auth.ok)return auth.response
    try{return NextResponse.json(await shoppingProductions(auth.requester.email.toLowerCase()),{headers:{'Cache-Control':'no-store'}})}
    catch(e:any){return NextResponse.json({error:e.message},{status:e.status||503})}
}
export async function POST(req:Request) {
    const auth=await requireStdUser(req);if(!auth.ok)return auth.response
    try{
        const reader=req.body?.getReader();if(!reader)throw Error('입력 내용이 없습니다.')
        const chunks:Uint8Array[]=[];let size=0
        while(true){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>64000){await reader.cancel();throw Error('입력 용량을 초과했습니다.')}chunks.push(r.value)}
        const body=JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if(body.action){
            const {items}=await shoppingProductions(auth.requester.email.toLowerCase())
            if(!items.some((r:any)=>r.id===body.id))return NextResponse.json({error:'내 쇼핑쇼츠 작업을 확인하세요.'},{status:404})
            await controlShoppingProduction(auth.requester.email.toLowerCase(),body)
            return NextResponse.json({success:true})
        }
        if(body.category_selection) {
            const selection=body.category_selection
            const {notes}=await readSelection(selection,'shopping')
            body.settings={...body.settings,look:selection.style,length_mode:'fixed',target_seconds:selection.length,product_details:[body.settings?.product_details,notes].filter(Boolean).join('\n')}
        }
        return NextResponse.json(await startShoppingProduction(auth.requester.email.toLowerCase(),body),{status:201})
    }catch(e:any){return NextResponse.json({error:e.message||'쇼핑쇼츠 제작 요청을 확인하세요.'},{status:e.status||400})}
}
