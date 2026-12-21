'use strict';
let historyPage=0,historyMore=false,historyRevision=0,historyLoading=false,resultSource=null,historyLastSuccess=0,storageLastSuccess=0;
const typeNames={new:'신규 대본',repair:'대본 리페어',grounded:'자료 기반',topics:'토픽 구성',script_generate:'대본 생성',script_plan_generate:'대본 기획',codex_content_generate:'콘텐츠 패키지',publish_metadata_generate:'메타데이터',sfx_plan_generate:'효과음 구성'};
function mediaThumbnail(media,title){
  const box=element('div',undefined,'history-thumbnail'),caption=element('span',media?.thumbnail?.label||'썸네일 미확인','thumbnail-caption');
  const url=media?.thumbnail?.url;
  if(url&&/^https:\/\//i.test(url)){
    const img=element('img');img.src=url;img.alt=(title||'대본')+' 썸네일';img.loading='lazy';img.referrerPolicy='no-referrer';
    img.onerror=()=>{img.remove();box.classList.add('thumbnail-empty');caption.textContent='썸네일 로드 실패';};
    box.append(img);
  }else{box.classList.add('thumbnail-empty');box.append(element('span','▧','thumbnail-placeholder'));}
  box.append(caption);return box;
}
function mediaBadges(media){
  const group=element('div',undefined,'media-badges');
  const names={ready:'생성됨',partial:'일부 생성',not_started:'미생성',running:'생성 중',failed:'실패',unknown:'미확인',unverified:'파일 미확인'};
  for(const [key,label] of [['characters','캐릭터'],['images','장면 이미지']]){
    const info=media?.[key]||{status:'unknown',count:0,total:0};
    const count=info.total?` ${info.count}/${info.total}`:info.count?` ${info.count}개`:'';
    const badge=element('span',`${label} · ${names[info.status]||'미확인'}${count}`,'media-badge');
    badge.dataset.status=info.status;badge.title=media?.basis||'미디어 기록 미확인';group.append(badge);
  }
  return group;
}
function historyRow(job){
  const row=element('div',undefined,'job'),info=element('div',undefined,'job-info');
  info.append(titleNode({...job,title:job.title||'제목 없음'}));
  const date=job.created_at?new Date(job.created_at*1000).toLocaleString('ko-KR'):'';
  info.append(element('small',`${job.origin==='legacy'?'기존 워커':'전용 워커'} · ${typeNames[job.job_type||job.mode]||job.job_type||job.mode} · ${date}`));
  info.append(element('small',`${labels[job.status]||job.status} · ${displayLabel(job.stage)}`));
  info.append(mediaBadges(job.media));
  if(job.media)info.append(element('small',job.media.basis,'media-basis'));
  if(job.sync_status==='pending')info.append(element('small','Database 저장 대기 · 로컬 복구본 보관 중','sync-warning'));
  if(job.sync_status==='conflict')info.append(element('small','저장 버전 충돌 · 로컬 결과와 원격 사본 보존 · 비교 후 복구 필요','sync-warning'));
  const button=element('button','결과 보기');
  button.onclick=async()=>{await showJob(job.id,job.origin||'dedicated');if(selectedJob?.id===job.id)$('result').scrollIntoView({behavior:'smooth',block:'start'});};
  row.append(mediaThumbnail(job.media,job.title),info,button);return row;
}
async function loadHistory(){
  const revision=++historyRevision;historyLoading=true;
  const params=new URLSearchParams({page:historyPage,origin:$('history-origin').value,state:$('history-state').value,q:$('history-search').value});
  $('history-count').textContent=historyLastSuccess?'이력 갱신 중 · 이전 조회 결과 유지':'Database 이력 불러오는 중…';
  try{
    const data=await api('history?'+params);if(revision!==historyRevision)return;
    $('jobs').replaceChildren(...data.items.map(historyRow));
    if(!data.items.length)$('jobs').append(element('p','조회 조건에 맞는 작업이 없습니다.','muted'));
    historyLastSuccess=(data.checked_at?data.checked_at*1000:Date.now());
    $('history-count').textContent=`전체 ${(data.total??data.items.length).toLocaleString()}건 · ${new Date(historyLastSuccess).toLocaleTimeString('ko-KR')} 조회${data.cached?' · 최근 조회 결과':''}`;
    historyMore=data.has_more;$('history-page').textContent=`${historyPage+1} 페이지`;
    $('history-previous').disabled=historyPage===0;$('history-next').disabled=!historyMore;
  }catch(e){if(revision!==historyRevision)return;const scope=e.kind==='database_read'?'이력 Database 조회 실패':'이력 응답 지연 · 웹·워커 연결 확인 필요';const previous=historyLastSuccess?` · ${new Date(historyLastSuccess).toLocaleTimeString('ko-KR')} 조회 목록 유지`:'';$('history-count').textContent=scope+previous+' · '+e.message;}
  finally{if(revision===historyRevision)historyLoading=false;}
}
window.refreshManagement=async data=>{
  const pending=data.jobs.filter(j=>['pending','conflict'].includes(j.sync_status));
  if(data.storage?.connected)storageLastSuccess=(data.storage.checked_at?data.storage.checked_at*1000:Date.now());
  $('storage-status').textContent=data.storage?.connected?'Database 최근 조회 정상':'Database 현재 조회 확인 필요';
  const checked=storageLastSuccess?`마지막 정상 조회 ${new Date(storageLastSuccess).toLocaleTimeString('ko-KR')} · `:'';
  $('storage-note').textContent=checked+(displayLabel(data.storage?.error)|| (pending.length?`${pending.length}개 작업 저장 확인 필요 · 작업별 상태 확인`:'작업·결과·승인 기록 저장 / 로컬 복구본 유지'));
  $('local-pending').hidden=!pending.length;
  $('local-pending').replaceChildren(element('h3','Database 저장 대기'),...pending.map(historyRow));
  if(!historyLoading)await loadHistory();
};
for(const id of ['history-origin','history-state'])$(id).onchange=()=>{historyPage=0;loadHistory();};
$('history-search-button').onclick=()=>{historyPage=0;loadHistory();};
$('history-search').onkeydown=e=>{if(e.key==='Enter')$('history-search-button').click();};
bindConsoleSearch($('history-search'),()=>{historyPage=0;historyRevision++;historyLoading=false;});
$('history-previous').onclick=()=>{if(historyPage>0){historyPage--;loadHistory();}};
$('history-next').onclick=()=>{if(historyMore){historyPage++;loadHistory();}};
window.renderManagementResult=(data,origin)=>{
  resultSource=data.source_link;
  let chapterPanel=$('story-chapter-progress');
  if(!chapterPanel){chapterPanel=element('div',undefined,'callout');chapterPanel.id='story-chapter-progress';$('result-status').after(chapterPanel);}
  chapterPanel.replaceChildren();chapterPanel.hidden=!data.story_progress;
  if(data.story_progress){const state=data.story_progress;chapterPanel.append(element('strong',`장편 야담 · 검토 완료 ${state.completed_chapters||0}/${state.total_chapters||0}장`));for(const chapter of state.chapters||[])chapterPanel.append(element('p',`${chapter.chapter_number}장 · ${chapter.title} · 검토본 저장됨`));if(['failed','interrupted'].includes(data.job.status))chapterPanel.append(element('p','완료한 장을 보존하고, 아래 이어서 제작 버튼으로 재개할 수 있습니다.'));}
  $('result-origin').textContent=data.result_origin||'저장된 작업 결과';
  let mediaPanel=$('result-media');
  if(!mediaPanel){mediaPanel=element('div',undefined,'result-media');mediaPanel.id='result-media';$('result-origin').after(mediaPanel);}
  const info=element('div');info.append(mediaBadges(data.media),element('small',data.media?.basis||'미디어 기록 미확인'));
  mediaPanel.replaceChildren(mediaThumbnail(data.media,data.job.title),info);
  $('result-data').textContent=Object.keys(data.result_data||{}).length?JSON.stringify(data.result_data,null,2):'이 작업에 저장된 결과 데이터가 없습니다.';
  $('result-source').hidden=!resultSource;
  $('retry-job').hidden=origin==='legacy'||!['failed','interrupted'].includes(data.job.status);
  $('retry-job').disabled=busy;
  $('retry-job').textContent=data.story_progress?'완료한 장 보존 · 이어서 제작':'같은 요청으로 재실행';
  $('sync-job').hidden=origin==='legacy'||data.job.sync_status!=='pending';
};
$('result-source').onclick=async()=>{if(!resultSource)return;const item={...resultSource};view('repair');await readSource(item);};
$('sync-job').onclick=async()=>{if(!selectedJob)return;const id=selectedJob.id;$('sync-job').disabled=true;try{await api('jobs/'+id+'/sync',{});notice('Database에 요청·결과·승인 기록을 저장했습니다.');await showJob(id);await refresh();}catch(e){error(e.message);}finally{$('sync-job').disabled=false;}};
$('retry-job').onclick=async()=>{
  if(!selectedJob||busy)return;
  $('retry-job').disabled=true;
  try{const job=await api('jobs/'+selectedJob.id+'/retry',{});await refresh();await showJob(job.id);notice(job.id===selectedJob.id?'완료한 장을 보존하고 이어서 작업합니다.':'재시도 작업을 시작했습니다.');}catch(e){error(e.message);}finally{$('retry-job').disabled=busy;}
};
refresh();
