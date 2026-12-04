const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), ts=require('typescript')

function authFixture(membership) {
    const profile={id:'account',email:'owner@example.test',membership_tier:membership,is_approved:true}
    const exports={}
    new Function('exports','require',ts.transpileModule(fs.readFileSync('lib/stdWeb.ts','utf8'),
        {compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText)(exports,name=>{
        if(name==='next/server')return {NextResponse:Response}
        if(name==='@supabase/supabase-js')return {createClient:()=>({auth:{getUser:async()=>({data:{user:null}})}})}
        if(name==='./desktopSession')return {getEmailFromDesktopToken:token=>token==='valid-fixture' ? profile.email : null}
        if(name==='./supabaseAdmin')return {supabaseAdmin:{from:()=>{
            const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:profile})};return q
        }}}
        if(name.startsWith('./'))return {} // Unused subtitle/authoring helpers; never called in authentication.
        return require(name)
    })
    return token=>exports.requireStdUser(new Request('https://studio.test/api/std/projects/fixture/scene-ae',
        {headers:token ? {authorization:'Bearer '+token} : {}}))
}

test('STD and PRO retain the existing authentication contract and account tier',async()=>{
    for(const tier of ['std','pro']) {
        const auth=authFixture(tier), result=await auth('valid-fixture')
        assert.equal(result.ok,true);assert.equal(result.requester.profile.membership_tier,tier)
        assert.equal(result.requester.email,'owner@example.test')
        const absent=await auth(), invalid=await auth('invalid-fixture')
        assert.equal(absent.response.status,401);assert.equal(invalid.response.status,401)
    }
})
