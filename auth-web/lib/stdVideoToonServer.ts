import {createHash,randomUUID} from 'node:crypto'
import sharp from 'sharp'
import {supabaseAdmin as db} from './supabaseAdmin'
import {uploadGcsBuffer} from './gcsStorage'
import {reviewContext} from './stdWebtoonReview'
import {defaultMotionDraft} from './stdMotionStudio'
import {isWuxiaMovingtoon} from './stdWuxiaPresentation'
import {VIDEO_TOON,TOON_ROLES,normalizeVideoToon,requireToonAsset,validateToonScene,type VideoToonDraft} from './stdVideoToon'

export const toonContext=reviewContext
export function assertToonEditable(project:any,expected:string) {
    if(!expected||project.updated_at!==expected)throw Error('다른 편집이 저장됐습니다. 최신 내용을 불러온 뒤 다시 저장하세요.')
    if(project.submitted_at||['approved','completed','paid','review_requested','canceled','cancelled'].includes(project.status))throw Error('제출·확정·취소된 프로젝트는 보존됩니다. 편집 가능한 프로젝트에서 작업하세요.')
}
export async function saveVideoToon(ctx:Awaited<ReturnType<typeof toonContext>>,raw:unknown,expected:string,adoption?:{job_id:string;fingerprint:string}) {
    assertToonEditable(ctx.project,expected)
    const draft=normalizeVideoToon(raw),p=ctx.project.project_payload||{},settings=p.render_settings||{}
    for(const [number,scene] of Object.entries(draft.scenes)){
        const row=ctx.scenes.find(s=>Number(s.scene_number)===Number(number))
        if(!row)throw Error(number+'번 씬이 없습니다.')
        if(row.metadata?.scene_panel_composition)throw Error(number+'번 씬에는 패널 편집이 있습니다. 기존 편집을 보존한 별도 씬을 사용하세요.')
        if(draft.enabled)validateToonScene(scene,ctx.project.id,Number(number),ctx.assets,p.subtitles||[])
    }
    if(draft.enabled&&!Object.keys(draft.scenes).length)throw Error('영상툰 장면을 먼저 구성하세요.')
    if(draft.enabled&&isWuxiaMovingtoon(ctx.project))throw Error('이 프로젝트는 무협 전용 제작 흐름을 사용합니다. 기존 연출을 보존한 일반 영상툰 프로젝트에서 구성해 주세요.')
    if(draft.enabled&&settings.webtoon_review)throw Error('이 프로젝트는 원본 웹툰 리뷰 편집을 사용합니다. 기존 리뷰를 보존한 별도 프로젝트에서 캐릭터 영상툰을 구성하세요.')
    const previous=settings.video_toon
    // Append a recoverable configuration version before changing the active selection.
    if(previous){const archived=await db.from('std_project_assets').insert({id:randomUUID(),project_id:ctx.project.id,asset_type:'other',status:'uploaded',file_name:'video-toon-version.json',mime_type:'application/json',metadata:{kind:'video_toon_revision',contract:VIDEO_TOON,project_updated_at:expected,draft:previous}});if(archived.error)throw archived.error}
    const motion=defaultMotionDraft(settings.motion)
    const previousMotion=Object.prototype.hasOwnProperty.call(settings,'video_toon_previous_motion')?settings.video_toon_previous_motion:settings.motion??null
    const nextSettings={...settings,video_toon:draft,...(adoption?{video_toon_last_preparation:adoption}:{}),
        ...(draft.enabled?{video_toon_previous_motion:previousMotion,motion:{...motion,enabled:true,production_method:'ae',final_renderer:'python',edit_mode:undefined,web:undefined,automation:{mode:'ae_only',max_ai_clips:1,max_ai_seconds:5}}}
            :previous?.enabled?{motion:previousMotion??undefined,video_toon_previous_motion:undefined}:{}),
    }
    const saved=await db.from('std_projects').update({project_payload:{...p,render_settings:nextSettings},updated_at:new Date().toISOString()}).eq('id',ctx.project.id).eq('employee_email',ctx.project.employee_email).eq('updated_at',expected).is('submitted_at',null).select('id,updated_at').maybeSingle()
    if(saved.error)throw saved.error
    if(!saved.data)throw Error('다른 편집이 저장되었습니다. 기존 편집을 다시 불러오세요.')
    return {...saved.data,draft}
}
export async function uploadToonAsset(ctx:Awaited<ReturnType<typeof toonContext>>,form:FormData,userId:string) {
    assertToonEditable(ctx.project,String(form.get('expected_updated_at')||''))
    const file=form.get('file'),role=String(form.get('role')||''),observations=String(form.get('observations')||'').trim()
    if(!(file instanceof File)||!file.size||file.size>4*1024*1024||!TOON_ROLES.includes(role as any))throw Error('4MB 이하의 PNG와 자산 역할을 확인하세요.')
    if(observations.length<8||observations.length>2000||form.get('reviewed')!=='true')throw Error('실제 그림의 얼굴·손·투명 경계와 복원 배경을 확인하고 검토 내용을 적어 주세요.')
    const image=sharp(Buffer.from(await file.arrayBuffer()),{limitInputPixels:16000000}),meta=await image.metadata()
    if(meta.format!=='png'||!meta.width||!meta.height||meta.width<2||meta.height<2||meta.pages&&meta.pages>1)throw Error('정지 PNG 이미지를 사용하세요.')
    const png=await image.rotate().ensureAlpha().png().toBuffer(),decoded=await sharp(png).raw().toBuffer({resolveWithObject:true})
    let transparent=false,visible=false
    for(let i=3;i<decoded.data.length;i+=4){transparent ||= decoded.data[i]===0;visible ||= decoded.data[i]>0}
    if(!visible||role!=='background'&&!transparent)throw Error('인물·입·눈·부품에는 배경이 없는 투명 PNG가 필요합니다.')
    if(role==='background'&&transparent)throw Error('배경은 빈 구멍이 없는 완성된 복원판이어야 합니다.')
    const character=String(form.get('character')||'').trim(),expression=String(form.get('expression')||'neutral'),view=String(form.get('view')||'front'),parent=String(form.get('pose_asset_id')||'')
    if(role!=='background'&&(!character||character.length>100))throw Error('캐릭터의 실제 이름을 입력하세요.')
    if(!['neutral','happy','angry','sad','surprised','afraid','thinking','listening'].includes(expression)||!['front','left','right','back'].includes(view))throw Error('표정과 시점을 확인하세요.')
    if(!['background','pose'].includes(role)){
        const pose=requireToonAsset(ctx.assets,parent,ctx.project.id,'pose')
        if(pose.metadata.width!==decoded.info.width||pose.metadata.height!==decoded.info.height||pose.metadata.character!==character)throw Error('부품·입·눈은 연결할 포즈와 이름·캔버스 크기가 같아야 합니다.')
    }
    const pivot=[Number(form.get('pivot_x')??.5),Number(form.get('pivot_y')??.5)]
    if(role==='part'&&(form.get('clean_underlay')!=='true'||pivot.some(v=>!Number.isFinite(v)||v<0||v>1)))throw Error('움직일 부품 아래가 복원된 포즈와 회전 중심을 확인하세요.')
    const id=randomUUID(),sha256=createHash('sha256').update(png).digest('hex')
    const stored=await uploadGcsBuffer({objectPath:`std-video-toon/${ctx.project.id}/${id}.png`,data:png,contentType:'image/png'})
    const metadata={kind:'video_toon_library',role,character,expression,view,pose_asset_id:parent||null,pivot,clean_underlay:role==='part',width:decoded.info.width,height:decoded.info.height,has_transparency:transparent,sha256,gcs_bucket:stored.bucket,gcs_path:stored.path,
        review:{sha256,passed:true,observations,reviewed_by:userId,reviewed_at:new Date().toISOString()}}
    const result=await db.from('std_project_assets').insert({id,project_id:ctx.project.id,asset_type:'other',status:'uploaded',file_name:file.name.slice(0,200),mime_type:'image/png',file_size:png.length,metadata}).select('*').single()
    if(result.error)throw result.error
    return result.data
}
