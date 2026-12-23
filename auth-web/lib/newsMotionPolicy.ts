const canonical=(v:any):any=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v
const norm=(v:string)=>v.toLowerCase().replace(/[^가-힣a-z0-9]/g,'')
export function newsMotionMetrics(visuals:any[],catalog:any[],scenes:any[],total:number){
 const by=new Map<string,any>(catalog.map(a=>[a.id,a]));let video=0,photo=0,info=0,ceremony=0,measures=0,dimensions=0
 for(let i=0;i<visuals.length;i++){
  if(!visuals[i].shots?.length||visuals[i].shots.length>12)throw Error('동영상 정보 오버레이의 컷 구성을 확인하세요.')
  for(const s of visuals[i].shots){
   const a=by.get(s.asset_id);if(!a||a.authorship==='source_bound_infographic/v1'||!Number.isFinite(s.duration)||s.duration<2||s.duration>(a.kind==='image'?4:7)+.001)throw Error('긴 사진·독립 그래픽 대신 짧은 실제 동영상으로 재편집하세요.')
   if(a.kind==='video')video+=s.duration;else photo+=s.duration
   if(a.coverage==='ceremony')ceremony+=s.duration
   const o=s.overlay;if(!o)continue
   const c=by.get(o.asset_id),rows=o.rows||[]
   if(a.kind!=='video'||!c||c.authorship!=='source_bound_infographic/v1'||c.chart_scene!==i+1||!Number.isFinite(o.start)||o.start<.3||o.start>2||!Number.isFinite(o.duration)||o.duration<2||o.duration>6||o.start+o.duration>s.duration-.15||!['left','right','top'].includes(o.layout||'left')||!Array.isArray(rows)||rows.length<1||rows.length>2||new Set(rows).size!==rows.length||rows.some((r:any)=>!Number.isInteger(r)||r<0||r>=c.chart_spec.rows.length))throw Error('반투명 정보와 실제 동영상·원문 도식의 연결을 확인하세요.')
   if(o.source_sha256!==undefined&&(o.source_sha256!==c.sha256||o.spec_sha256!==c.authored_spec_sha256))throw Error('정보 오버레이의 원본 도식 해시가 다릅니다.')
   info+=o.duration;if(c.chart_spec.kind==='dimensions')dimensions++
   const m=o.measurement;if(m){
    if(c.chart_spec.kind!=='dimensions'||typeof m.subject!=='string'||norm(m.subject).length<4||!norm(a.description||'').includes(norm(m.subject))||!norm(c.chart_spec.title+' '+scenes[i].text).includes(norm(m.subject))||!Array.isArray(m.keyframes)||m.keyframes.length!==3)throw Error('공표 길이선은 실제 대상 함정의 측면에만 연결하세요.')
    for(const k of m.keyframes){const pts=[k.bow,k.stern];if(pts.some((p:any)=>!Array.isArray(p)||p.length!==2||p.some((v:any)=>!Number.isFinite(v))||p[0]<.02||p[0]>.98||p[1]<.2||p[1]>.72)||Math.abs(pts[0][0]-pts[1][0])<.3||Math.abs(pts[0][1]-pts[1][1])>.18)throw Error('선수·선미가 보이는 실제 구도를 확인하세요.')}
    measures++
   }
  }
 }
 if(video/total<.85-1e-6||photo/total>.15+1e-6||info/total<.25-1e-6||info/total>.6+1e-6||ceremony/total>.1001)throw Error('동영상 85% 이상·사진 15% 이하·정보 노출 25~60%·진수식 10% 이하로 재편집하세요.')
 return {version:'motion_overlay_v1',video_seconds:video,photo_seconds:photo,overlay_seconds:info,ceremony_seconds:ceremony,measurement_shots:measures,dimension_shots:dimensions,needs_repair:false}
}
export function newsMotionEditVisuals(edit:any[],timeline:any[],total:number){
 let previous=0
 return edit.map((e,i)=>{const stop=Math.round((i+1<timeline.length?timeline[i+1].start:total)*30),frames=stop-previous;previous=stop;const sum=e.shots.reduce((n:number,s:any)=>n+s.weight,0);let remaining=frames;return {scene:i+1,duration:frames/30,shots:e.shots.map((s:any,n:number)=>{if(!Number.isFinite(s.weight)||s.weight<.5||s.weight>2)throw Error('컷 가중치를 확인하세요.');const f=n===e.shots.length-1?remaining:Math.round(frames*s.weight/sum);remaining-=f;return {...s,duration:f/30}})}})
}
export function sameMotionOverlay(a:any,b:any){const clean=(o:any)=>o?Object.fromEntries(['asset_id','start','duration','layout','rows','measurement'].filter(k=>o[k]!==undefined).map(k=>[k,o[k]])):null;return JSON.stringify(canonical(clean(a)))===JSON.stringify(canonical(clean(b)))}
