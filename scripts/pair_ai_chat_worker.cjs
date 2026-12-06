// Operator-only pairing. Never called from a browser or an untrusted chat request.
const {load}=require('./std_web_runtime.cjs'),db=load('supabaseAdmin').supabaseAdmin
const [worker,owner]=process.argv.slice(2)
if(!/^integrated-[a-f0-9]{24}$/.test(worker||'')||!/^\S+@\S+\.\S+$/.test(owner||''))throw Error('Pass integrated worker ID and authorized owner email')
;(async()=>{
 const found=await db.from('std_ai_chat_workers').select('id').eq('id',worker).single();if(found.error)throw Error('Integrated worker has not registered')
 const result=await db.from('std_ai_chat_worker_owners').upsert({worker_id:worker,owner_email:owner.toLowerCase(),enabled:true},{onConflict:'worker_id,owner_email'});if(result.error)throw Error(result.error.message)
 console.log('Authorized account paired to the integrated worker')
})().catch(e=>{console.error(e.message);process.exitCode=1})
