import {randomBytes} from 'node:crypto'
import {supabaseAdmin} from './supabaseAdmin'
import {getGcsPublicationMetadata,readGcsPublicationRange} from './gcsStorage'
import {shoppingMp4Info} from './stdShoppingMedia'
import {socialHash,socialKey,SocialStore} from './socialPublishingStore'
import {socialFail,type SocialSource} from './socialPublishing'

const uuid=(v:string)=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v)
async function read(q:any){const r=await q.abortSignal(AbortSignal.timeout(10000));if(r.error)socialFail('최종 영상 자료 조회에 실패했습니다.',503);return r.data}
export class SocialSourceReader {
    constructor(private readonly db:any=supabaseAdmin,private readonly store=new SocialStore()){}
    async resolve(owner:string,projectId:string):Promise<SocialSource>{
        if(!uuid(projectId))socialFail('게시할 쇼츠 프로젝트를 선택하세요.')
        const p=await read(this.db.from('std_projects').select('id,title,status,list_deleted_at,shopping_final:progress_payload->>shopping_final_asset_id,format:project_payload->render_settings->output_format,planned_format:project_payload->structure->render_settings->output_format').eq('id',projectId).eq('employee_email',owner).maybeSingle())
        if(!p)socialFail('내 쇼츠 프로젝트를 찾지 못했습니다.',404)
        if(['cancelled','canceled'].includes(p.status)||p.list_deleted_at)socialFail('취소되거나 삭제된 프로젝트는 새로 게시하지 않습니다.',409)
        const format=p.format||p.planned_format;if(format&&(format.mode!=='shorts'||format.aspect_ratio!=='9:16'))socialFail('현재 쇼츠 모드인 프로젝트만 게시할 수 있습니다. 롱폼은 변경하지 않습니다.')
        const runs=await read(this.db.from('std_ai_chat_production_runs').select('id,plan_id,final_asset_id,final_sha256,updated_at').eq('owner_email',owner).eq('project_id',projectId).eq('state','completed').not('final_asset_id','is',null).order('updated_at',{ascending:false}).limit(1)),run=runs?.[0]
        const renders=await read(this.db.from('remote_render_queue').select('id,updated_at,sha256:metadata->>sha256,bucket:metadata->>gcs_bucket,path:metadata->>gcs_path,shopping_run:metadata->>shopping_production_run_id').eq('email',owner).eq('status','completed').contains('metadata',{std_web_project_id:projectId}).order('updated_at',{ascending:false}).limit(1)),render=renders?.[0]
        // A completed renderer is not yet a shopping production's adopted final.
        if(render?.shopping_run&&run?.id!==render.shopping_run)socialFail('쇼핑쇼츠 최종 파일 채택을 확인 중입니다. 잠시 후 다시 확인하세요.',503)
        let assetId=p.shopping_final||run?.final_asset_id
        const useRender=render?.sha256&&render?.bucket&&render?.path&&(!run||Date.parse(render.updated_at)>Date.parse(run.updated_at))
        let query=this.db.from('std_project_assets').select('id,project_id,asset_type,status,mime_type,file_size,metadata').eq('project_id',p.id)
        if(useRender)query=query.contains('metadata',{kind:'motion_final',sha256:render.sha256,gcs_bucket:render.bucket,gcs_path:render.path}).order('created_at',{ascending:false}).limit(1)
        else{if(!uuid(assetId||''))socialFail('이 프로젝트에서 저장된 최종 쇼츠 MP4를 찾지 못했습니다.');query=query.eq('id',assetId)}
        const result=await read(query.maybeSingle()),a=result,m=a?.metadata||{}
        if(!a||a.asset_type!=='video'||!['uploaded','assigned'].includes(a.status)||m.kind!=='motion_final'||a.mime_type!=='video/mp4'||!m.gcs_bucket||!m.gcs_path||!/^[a-f0-9]{64}$/.test(m.sha256||''))socialFail('검증된 최종 MP4와 저장 위치를 확인하세요.')
        if(m.width!==1080||m.height!==1920||!(m.duration_seconds>0&&m.duration_seconds<=180))socialFail('게시 대상은 1080×1920, 180초 이하의 완성 쇼츠입니다. 롱폼은 이 경로에서 게시하지 않습니다.')
        const storage=await getGcsPublicationMetadata({bucket:m.gcs_bucket,objectPath:m.gcs_path});if(storage.size<100||storage.size>128*1024*1024||!/^\d+$/.test(storage.generation)||Number(a.file_size)!==storage.size)socialFail('최종 영상의 실제 저장 파일과 용량을 확인하세요. 게시 지원 용량은 128MB입니다.')
        let shopping:any={};if(run?.plan_id){const plan=await read(this.db.from('std_ai_chat_production_plans').select('shopping:settings->script->shopping').eq('id',run.plan_id).eq('owner_email',owner).maybeSingle());shopping=plan?.shopping||{}}
        const product=shopping.product_source?.product||{},images=await read(this.db.from('std_project_assets').select('id').eq('project_id',p.id).eq('asset_type','image').in('status',['uploaded','assigned']).order('created_at',{ascending:false}).limit(8))
        let product_url='';try{const u=new URL(shopping.product_url||'');if(['http:','https:'].includes(u.protocol)&&!u.username&&!u.password)product_url=u.toString()}catch{}
        const managed=run?.plan_id?await this.store.get(socialKey(owner,'commerceplans',run.plan_id)):null,publication=managed?this.store.unpack(managed):null
        // A travel confirmation belongs to this adopted final, never a later replacement.
        const target=shopping.travel?.youtube
        const disabled=shopping.publication_scope==='save_only'||
            (shopping.travel&&(!target||run?.final_asset_id!==a.id||run?.final_sha256!==m.sha256))
        return{project_id:p.id,asset_id:a.id,sha256:m.sha256,title:String(p.title||'쇼핑쇼츠').slice(0,100),product_name:String(product.name||p.title||'').slice(0,200),product_url,width:m.width,height:m.height,duration:m.duration_seconds,size:storage.size,bucket:m.gcs_bucket,path:m.gcs_path,generation:storage.generation,
            ...(target?{travel_channel:target}:{}),...(disabled?{auto_publish_disabled:true}:{}),images:(images||[]).map((i:any)=>({id:i.id,url:`/api/std/projects/${p.id}/assets/file?assetId=${i.id}`})),...(publication?.owner===owner?{publication_workflow_id:publication.workflow_id}:{})}
    }
    async verify(owner:string,source:SocialSource){const current=await this.resolve(owner,source.project_id);if(current.asset_id!==source.asset_id||current.sha256!==source.sha256||current.generation!==source.generation||current.path!==source.path||current.bucket!==source.bucket)socialFail('최종 영상 버전이 변경됐습니다. 새 영상을 확인하고 요청하세요.',409)}
    async transmissionAllowed(owner:string,projectId:string){
        const p=await read(this.db.from('std_projects').select('id,status,list_deleted_at,format:project_payload->render_settings->output_format,planned_format:project_payload->structure->render_settings->output_format').eq('id',projectId).eq('employee_email',owner).maybeSingle())
        const f=p?.format||p?.planned_format
        return !!p&&!p.list_deleted_at&&!['canceled','cancelled'].includes(p.status)&&(!f||f.mode==='shorts'&&f.aspect_ratio==='9:16')
    }
    async bytes(source:SocialSource){const parts:Buffer[]=[];for(let start=0;start<source.size;start+=8*1024*1024)parts.push(await this.range(source,start,Math.min(source.size-1,start+8*1024*1024-1)));const bytes=Buffer.concat(parts);if(socialHash(bytes)!==source.sha256)socialFail('최종 영상의 파일 해시가 다릅니다.',409);const info=shoppingMp4Info(bytes);if(Math.abs(info.duration_seconds-source.duration)>.1)socialFail('최종 영상의 재생 길이가 다릅니다.',409);return bytes}
    async range(source:SocialSource,start:number,end:number){return readGcsPublicationRange({bucket:source.bucket,objectPath:source.path,generation:source.generation,start,end})}
    async capability(owner:string,jobId:string,source:SocialSource,origin:string){const token=randomBytes(32).toString('base64url'),key=socialKey(owner,'media',socialHash(token));if(!await this.store.insert(key,{owner,job_id:jobId,source,expires:Date.now()+86400000}))socialFail('미디어 전달 주소 생성에 실패했습니다.');return`${origin}/api/commerce/social/media/${socialHash(owner.toLowerCase())}.${token}`}
    async media(request:Request,token:string){
        if(!/^[a-f0-9]{64}\.[A-Za-z0-9_-]{43}$/.test(token))return new Response(null,{status:404})
        const [scope,secret]=token.split('.'),row=await this.store.get(`air_social_v1:${scope}:media:${socialHash(secret)}`),v=row?this.store.unpack(row):null
        if(!v||v.expires<Date.now())return new Response(null,{status:404})
        const jobRow=await this.store.get(socialKey(v.owner,'jobs',v.job_id)),job=jobRow?this.store.unpack(jobRow):null
        if(!job||['cancelled','failed'].includes(job.state)||job.source.sha256!==v.source.sha256)return new Response(null,{status:404})
        const source:SocialSource=v.source,total=source.size,headers:Record<string,string>={'Content-Type':'video/mp4','Content-Disposition':'inline; filename="shorts.mp4"','Cache-Control':'private, no-store','Accept-Ranges':'bytes','X-Content-Type-Options':'nosniff'}
        const range=request.headers.get('range');let start=0,end=total-1,status=200
        if(range){const m=/^bytes=(\d*)-(\d*)$/.exec(range);if(!m||!m[1]&&!m[2])return new Response(null,{status:416,headers:{'Content-Range':`bytes */${total}`}});if(!m[1]){start=Math.max(0,total-Number(m[2]))}else{start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]))}if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=total||end<start)return new Response(null,{status:416,headers:{'Content-Range':`bytes */${total}`}});status=206;headers['Content-Range']=`bytes ${start}-${end}/${total}`}
        headers['Content-Length']=String(end-start+1);if(request.method==='HEAD')return new Response(null,{status,headers})
        let position=start;const reader=this;const stream=new ReadableStream<Uint8Array>({async pull(controller){if(position>end){controller.close();return}try{const last=Math.min(end,position+8*1024*1024-1),data=await reader.range(source,position,last);position=last+1;controller.enqueue(new Uint8Array(data))}catch{controller.error(Error('Media unavailable'))}}})
        return new Response(stream,{status,headers})
    }
    async completed(owner:string,after:string,afterId=''){
        if(!/^\d{4}-\d\d-\d\dT[\d:.]+(?:Z|\+00:00)$/.test(after)||!Number.isFinite(Date.parse(after))||afterId&&!uuid(afterId))socialFail('완성 쇼츠 조회 위치를 확인하세요.')
        const scope=(q:any)=>{q=afterId?q.or(`updated_at.gt.${after},and(updated_at.eq.${after},id.gt.${afterId})`):q.gt('updated_at',after);return read(q.order('updated_at').order('id').limit(10))}
        const [runs,renders]=await Promise.all([
            scope(this.db.from('std_ai_chat_production_runs').select('id,project_id,updated_at,final_asset_id,final_sha256').eq('owner_email',owner).eq('state','completed').not('final_asset_id','is',null)),
            scope(this.db.from('remote_render_queue').select('id,project_id:metadata->>std_web_project_id,updated_at,final_sha256:metadata->>sha256').eq('email',owner).eq('status','completed').not('metadata->>std_web_project_id','is',null)),
        ])
        return[...(runs||[]),...(renders||[])].filter(v=>uuid(v.project_id||'')).sort((a,b)=>Date.parse(a.updated_at)-Date.parse(b.updated_at)||a.id.localeCompare(b.id)).slice(0,10)
    }
}
