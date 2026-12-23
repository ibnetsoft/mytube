const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript')
const compile=f=>ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:1,target:9}}).outputText
const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve()}
function fixture(){
 const timers=new Map(),refs=[],requests=[],busy=[],listeners=new Map();let serial=0,index=0,previous,cleanup
 const document={hidden:false,addEventListener:(k,v)=>listeners.set(k,v),removeEventListener:k=>listeners.delete(k)}
 const timer=(fn,ms)=>{timers.set(++serial,{fn,ms});return serial},clear=id=>timers.delete(id),polling={},component={}
 new Function('exports','document','setTimeout','clearTimeout',compile('lib/stdVisiblePolling.ts'))(polling,document,timer,clear)
 const react={useRef:v=>refs[index++]||=( {current:v}),useEffect:(fn,deps)=>{if(previous&&deps.every((x,i)=>Object.is(x,previous[i])))return;cleanup?.();previous=deps;cleanup=fn()}}
 const mocks={react,'@/lib/stdVisiblePolling':polling,'./StdTtsNotice':{ttsNoticeCopy:()=>({progress:()=>'',counts:()=>'',saved:'',assembling:''})},'@/lib/stdTtsNoticeAcknowledgement':{ttsNoticeAcknowledged:()=>false},'@/lib/stdTtsErrorMessage':{formatTtsErrorMessage:x=>x},'@/lib/stdActionFeedback':{localizeStdActionError:x=>x}}
 new Function('exports','require','fetch','window',compile('components/StdBackgroundTts.tsx'))(component,k=>mocks[k],(url,opts)=>new Promise(resolve=>requests.push({url,...opts,resolve:(status=200,job=null)=>resolve({status,ok:status===200,json:async()=>({success:true,job})})})),{localStorage:{}})
 const props={projectId:'project',projectTitle:'Title',headers:{Authorization:'Bearer valid'},locale:'ko',refreshKey:0,onBusy:v=>busy.push(v),onNotice:()=>{}}
 return {requests,timers,busy,render(p={}){index=0;component.default({...props,...p})},tick(ms){const x=[...timers].find(([,v])=>v.ms===ms);assert(x,`Missing ${ms}`);timers.delete(x[0]);x[1].fn()},remount(){cleanup?.();previous=undefined;refs.length=0},stop:()=>cleanup?.()}
}
test('idle TTS waits five minutes and rerenders do not restart it; active jobs retain ten second observation',async()=>{
 const h=fixture();h.render();h.requests[0].resolve();await flush();assert([...h.timers.values()].some(t=>t.ms===300000))
 h.render({projectTitle:'Renamed',locale:'en',headers:{Authorization:'Bearer valid'},onBusy:()=>{}});assert.equal(h.requests.length,1)
 h.tick(300000);h.requests[1].resolve(200,{id:'job',status:'processing',ready:1,total:2});await flush();assert([...h.timers.values()].some(t=>t.ms===10000));h.stop()
})
test('401/403 stop the same session across remount and project changes; a fresh token resumes',async()=>{
 for(const status of [401,403]){const h=fixture();h.render();h.requests[0].resolve(status);await flush();assert.equal(h.timers.size,0);h.remount();h.render({projectId:'another'});assert.equal(h.requests.length,1);h.render({headers:{Authorization:'Bearer refreshed'}});assert.equal(h.requests.length,2);h.stop()}
 const h=fixture();h.render({headers:{Authorization:'Bearer std_impersonate_legacy'}});assert.equal(h.requests.length,0);h.stop()
})
