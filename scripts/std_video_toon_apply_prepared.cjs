// Local, credentialed preparation handoff. Only source-bound reviewed results are adopted.
const rt=require('./std_web_runtime.cjs')
const [job,lease]=process.argv.slice(2)
if(!/^[a-f0-9-]{36}$/.test(job||'')||!/^[a-f0-9]{32}$/.test(lease||''))throw Error('Invalid preparation handoff')
rt.load('stdVideoToonPreparation').applyPreparedToon(job,lease).then(r=>console.log(JSON.stringify({applied:true,updated_at:r.updated_at}))).catch(e=>{console.error(e.message);process.exitCode=1})
