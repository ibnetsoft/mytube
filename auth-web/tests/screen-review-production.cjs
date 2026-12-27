const test=require('node:test')
const assert=require('node:assert/strict')
const ts=require('typescript')
const fs=require('node:fs')
const load=require('./load-ts-module.cjs')

// Exercise the actual handlers without spending credits or writing into the user's account.
function moduleWith(file,deps){
    const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{
        compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
    }).outputText
    const exports={}
    new Function('exports','require','process',code)(exports,id=>{
        if (Object.hasOwn(deps,id)) return deps[id]
        if (id.startsWith('node:')||id==='next/server') return require(id)
        throw Error('unexpected dependency '+id)
    },{env:{DESKTOP_SESSION_SECRET:'test-only'}})
    return exports
}
test('only a confirmed review starts writing, and only its owner can synthesize its exact script',async()=>{
    const narration=load('lib/screenReviewNarration.ts')
    const actor='owner@example.invalid'
    let writes=0, voices=0, who=actor
    const production=moduleWith('lib/screenReviewProduction.ts',{
        './screenReviewNarration':narration,
        './elevenLabsKeys':{getConfiguredElevenLabsKeys:async()=>['unit-test']},
        './supabaseAdmin':{supabaseAdmin:{from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({})})})})}},
        './aiRouter':{generateJsonWithModelSetting:async()=>{writes++;return JSON.stringify({paragraphs:['검증 문장입니다. '.repeat(42)]})}}
    })
    const seen=new Set()
    const route=moduleWith('app/api/std/screen-review/produce/route.ts',{
        '@/lib/stdWeb':{requireStdUser:async()=>({ok:true,requester:{email:who,authenticatedEmail:who}})},
        '@/lib/videoCategoryStore':{readSelection:async(s,expected)=>{if(s.mode!==expected)throw Error()}},
        '@/lib/server-cache':{claimServerWindow:async key=>{if(seen.has(key))return false;seen.add(key);return true}},
        '@/lib/screenReviewSources':{cleanTitle:t=>t,collectReview:async name=>({name,summary:'설명',assets:[{kind:'image',label:'포스터',description:'작품 설명 검증을 위한 임시 테스트 문장입니다.'}]})},
        '@/lib/screenReviewProduction':{...production,speakReview:async()=>{voices++;return {success:true}}}
    })
    const post=body=>route.POST(new Request('https://example.invalid',{method:'POST',body:JSON.stringify(body)}))
    const settings={action:'start',title:'가상 작품',selection:{length:2,mode:'review'},confirmed:true,rights:true}
    assert.equal((await post({...settings,confirmed:false})).status,400)
    assert.equal((await post({...settings,rights:false})).status,400)
    assert.equal((await post({...settings,selection:{length:2,mode:'news'}})).status,409)
    assert.equal(writes,0)
    const response=await post(settings)
    assert.equal(response.status,200)
    const {chunks,dialogue,media}=await response.json()
    const owner=require('node:crypto').createHash('sha256').update(actor).digest('hex')
    const job={...dialogue,title:media.name,lines:chunks.flatMap(c=>c.lines)}
    assert.ok(production.validDialogue(owner,job))
    assert.ok(!production.validDialogue('other',job))
    assert.ok(!production.validDialogue(owner,{...job,title:'무관한 다른 제목'}))
    assert.ok(!production.validDialogue(owner,{...job,lines:['교체된 대본']}))
    assert.ok(!production.validDialogue(owner,{...job,expires:1}))
    const chunk=chunks[0]
    assert.equal((await post(settings)).status,429)
    assert.equal(writes,1)
    const voice={action:'voice',chunk}
    who='different@example.invalid'
    assert.equal((await post(voice)).status,403)
    who=actor
    assert.equal((await post({...voice,chunk:{...chunk,lines:['바뀐 문장']}})).status,403)
    assert.equal((await post({...voice,chunk:{...chunk,expires:1}})).status,403)
    assert.equal(voices,0)
    assert.equal((await post(voice)).status,200)
    assert.equal((await post(voice)).status,429)
    assert.equal(voices,1)
})
