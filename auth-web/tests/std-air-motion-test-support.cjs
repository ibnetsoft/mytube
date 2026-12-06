const clone=v=>structuredClone(v)
function memoryDb(tables){
 const state=clone(tables),writes=[];let calls=0
 return {state,writes,get calls(){return calls},from(table){calls++;state[table]??=[];let filters=[],ordering=[],bounds=null,mode='read',value,conflict='id',one=false,maybe=false,result
 const q={select(){return q},eq(k,v){filters.push(row=>k.split('->>').reduce((x,a)=>x?.[a],row)===v);return q},in(k,vs){filters.push(row=>vs.includes(row[k]));return q},order(k,opt={}){ordering.push([k,opt.ascending!==false]);return q},range(a,b){bounds=[a,b];return q},insert(v){mode='insert';value=v;return q},upsert(v,options={}){mode='upsert';value=v;conflict=options.onConflict||'id';return q},update(v){mode='update';value=v;return q},single(){one=true;return q},maybeSingle(){maybe=true;return q},then(resolve,reject){try{if(!result){let data=state[table].filter(row=>filters.every(f=>f(row))),error=null
 if(mode==='insert'){const values=Array.isArray(value)?value:[value];if(table==='std_project_assets'&&values.some(v=>v.file_name==null))error={code:'23502',message:'file_name is required'};else if(values.some(v=>state[table].some(x=>x.id===v.id)))error={code:'23505'};else{data=values.map(v=>({...clone(v),created_at:v.created_at||new Date().toISOString()}));state[table].push(...data);writes.push({table,mode,ids:data.map(v=>v.id)})}}
 else if(mode==='upsert'){const values=Array.isArray(value)?value:[value];data=values.map(v=>{const prior=state[table].find(x=>conflict.split(',').every(k=>x[k]===v[k]));if(prior){Object.assign(prior,clone(v));return prior}const added=clone(v);state[table].push(added);return added});writes.push({table,mode,ids:data.map(v=>v[conflict])})}
 else if(mode==='update'){data.forEach(v=>Object.assign(v,clone(value)));writes.push({table,mode,ids:data.map(v=>v.id)})}
 for(const [k,asc]of ordering.slice().reverse())data.sort((a,b)=>(typeof a[k]==='number'&&typeof b[k]==='number'?a[k]-b[k]:String(a[k]).localeCompare(String(b[k])))*(asc?1:-1));if(bounds)data=data.slice(bounds[0],bounds[1]+1)
 if(one&&data.length!==1&&!error)error={message:'Expected one row'};result={data:clone(one||maybe?data[0]||null:data),error}}
 return Promise.resolve(result).then(resolve,reject)}catch(e){return Promise.reject(e).then(resolve,reject)}}};return q}}
}
function loadFreeze(load){return load('lib/stdMotionAutomation.ts').freezeMotionCuts}
module.exports={memoryDb,loadFreeze}
