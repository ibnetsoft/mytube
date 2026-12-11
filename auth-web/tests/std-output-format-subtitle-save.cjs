const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript')
const load=require('./load-ts-module.cjs')
const vertical={version:1,mode:'shorts',aspect_ratio:'9:16'},long={version:1,mode:'longform',aspect_ratio:'16:9'}
function fixture(){
    const rows=[{id:'r',text:'keep voice',scene_number:1,start_num:0,end_num:2,voice_id:'approved'}]
    const settings={output_format:vertical,output_format_history:[{output_format:long}],bgm_volume:.4,motion:{version:1,enabled:false,aspect:'9:16',fps:24,scenes:{}}}
    const project={id:'p',employee_email:'owner',status:'in_progress',updated_at:'2026-12-06T00:00:00Z',project_payload:{subtitles:rows,render_settings:settings},progress_payload:{}}
    const writes=[]
    const db={async rpc(name,args){
        if(name==='std_subtitle_save_context')return {data:structuredClone(project)}
        assert.equal(name,'std_save_subtitle_patch');writes.push(args)
        project.project_payload={...project.project_payload,...args.p_payload};return {data:structuredClone(project)}
    },from(table){assert.equal(table,'std_project_scenes');const q={select(){return q},eq(){return q},then(resolve){return resolve({data:[{scene_number:1,scene_text:'keep voice'}]})}};return q}}
    const stubs={
        'next/server':{NextResponse:Response},'@/lib/stdWeb':{requireStdUser:async()=>({ok:true,requester:{email:'owner'}})},'@/lib/supabaseAdmin':{supabaseAdmin:db},
        '@/lib/stdTemplateOverlayPng':{persistTemplateOverlay:async(_id,s)=>s},
        '@/lib/stdWuxiaMouthRefresh':{preserveWuxiaMouthPreparation:(_old,next)=>next},
        '@/lib/stdAudioAnchors':{preserveAudioAnchors:(_old,next)=>next},
        '@/lib/stdContentIdentity':{bindProjectContent:(_p,next)=>next,speechText:()=>'',projectContentIdentity:()=>({script_sha256:'a'.repeat(64)}),contentHash:()=> 'b'.repeat(64)},
        '@/lib/stdUserWebPayload':{stripPostworkDirection:v=>v},
    }
    const pure=new Set(['stdProjectEditPolicy','stdSubtitleSaveContext','stdSubtitleDeletion','stdSubtitleSceneIntegrity','stdSubtitleFragments','stdSubtitleVoiceMerge','stdSubtitleSpeakerProgress','stdDialogueSceneIndex','stdMotionStudio','stdComic','stdVideoToon'])
    const ex={}
    new Function('exports','require',ts.transpileModule(fs.readFileSync('app/api/std/projects/[projectId]/route.ts','utf8'),{compilerOptions:{module:1,target:9}}).outputText)(ex,key=>stubs[key]||(pure.has(key.split('/').at(-1))?load(key.replace('@/','')+'.ts'):{}))
    return {rows,settings,writes,put:incoming=>ex.PATCH(new Request('https://fixture.invalid/api/std/projects/p',{method:'PATCH',body:JSON.stringify({render_settings_scope:'subtitle',project_payload:{subtitles:rows,render_settings:incoming},progress_payload:{subtitles_saved:true}})}),{params:{projectId:'p'}})}
}

test('actual subtitle PATCH retains the latest output format/history/motion when an old editor saves its style snapshot',async()=>{
    const f=fixture(),response=await f.put({output_format:long,motion:{version:1,enabled:false,aspect:'16:9',fps:24,scenes:{}},subtitle_font_size:'6'})
    assert.equal(response.status,200,JSON.stringify(await response.json()))
    assert.equal(f.writes.length,1)
    const saved=f.writes[0].p_payload
    assert.deepEqual(saved.render_settings.output_format,vertical)
    assert.deepEqual(saved.render_settings.output_format_history,f.settings.output_format_history)
    assert.equal(saved.render_settings.motion.aspect,'9:16');assert.equal(saved.render_settings.motion.enabled,false)
    assert.equal(saved.render_settings.bgm_volume,.4);assert.equal(saved.render_settings.subtitle_font_size,'6')
    assert.equal(saved.subtitles[0].voice_id,'approved');assert.equal(saved.subtitles[0].end_num,2)
})

test('old-ratio template pixels cannot be saved over the current portrait output',async()=>{
    const f=fixture(),response=await f.put({output_format:long,std_image_template_enabled:true,std_template_overlay_png_data_url:'data:image/png;base64,old',std_template_overlay_aspect:'16:9'})
    assert.equal(response.status,409);assert.match((await response.json()).error,/비율/);assert.equal(f.writes.length,0)
})
