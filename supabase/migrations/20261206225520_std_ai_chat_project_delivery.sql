-- Canonical, owner-scoped, idempotent delivery of already generated chat results.
create index if not exists std_ai_chat_image_source_lookup on public.std_ai_chat_requests(owner_email,(receipt->>'source_script_request_id'),created_at desc) where mode='image_generate' and state='completed';
create table public.std_ai_chat_project_links (
 source_request_id uuid primary key references public.std_ai_chat_requests(id),
 owner_email text not null, project_id uuid not null unique references public.std_projects(id),
 source_job_id text not null unique references public.script_worker_jobs(id), source_script_sha256 text not null,
 created_at timestamptz not null default now()
);
create table public.std_ai_chat_image_links (
 request_id uuid not null references public.std_ai_chat_requests(id), attempt integer not null,
 owner_email text not null, project_id uuid not null references public.std_projects(id),
 asset_id uuid not null unique references public.std_project_assets(id), artifact_id uuid not null references public.std_ai_chat_artifacts(id),
 scene_number integer not null, sha256 text not null, created_at timestamptz not null default now(), primary key(request_id,attempt)
);
alter table public.std_ai_chat_project_links enable row level security;
alter table public.std_ai_chat_image_links enable row level security;
revoke all on public.std_ai_chat_project_links,public.std_ai_chat_image_links from public,anon,authenticated;
grant select,insert,update on public.std_ai_chat_project_links,public.std_ai_chat_image_links to service_role;

create or replace function public.std_ai_chat_attach_image(p_owner text,p_request uuid,p_attempt integer,p_project uuid,p_revision timestamptz default null,p_replace boolean default false)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_requests%rowtype; p public.std_projects%rowtype; s public.std_project_scenes%rowtype;
 a public.std_ai_chat_artifacts%rowtype; link public.std_ai_chat_image_links%rowtype; source public.std_ai_chat_project_links%rowtype;
 number integer; asset uuid; m jsonb; url text; history jsonb;
begin
 select * into p from public.std_projects where id=p_project and employee_email=p_owner for update;
 if not found then raise exception '채팅등록: 내 프로젝트를 찾지 못했습니다'; end if;
 select * into r from public.std_ai_chat_requests where id=p_request and owner_email=p_owner for share;
 if not found or r.mode<>'image_generate' or r.state<>'completed' or r.attempt<>p_attempt then raise exception '채팅등록: 완료된 이미지 회차가 바뀌었습니다'; end if;
 select * into source from public.std_ai_chat_project_links where project_id=p.id and owner_email=p_owner;
 if r.receipt->>'source_script_request_id' is not null then
  if source.source_request_id::text is distinct from r.receipt->>'source_script_request_id' or source.source_script_sha256 is distinct from r.receipt->>'source_script_sha256' then raise exception '채팅등록: 원본 대본과 대상 프로젝트가 다릅니다'; end if;
  number:=(r.receipt->>'source_scene_number')::integer;
 else
  if r.context->>'project_id' is distinct from p.id::text then raise exception '채팅등록: 이미지의 대상 프로젝트가 다릅니다'; end if;
  number:=(r.context->>'scene_number')::integer;
 end if;
 select * into s from public.std_project_scenes where project_id=p.id and scene_number=number for update;
 if not found then raise exception '채팅등록: 대상 씬을 찾지 못했습니다'; end if;
 select * into link from public.std_ai_chat_image_links where request_id=r.id and attempt=r.attempt and owner_email=p_owner;
 if found then
  if link.project_id<>p.id then raise exception '채팅등록: 다른 프로젝트에 등록된 이미지입니다'; end if;
  return jsonb_build_object('project_id',p.id,'scene_number',number,'asset_id',link.asset_id,'registered',true,'selected',s.metadata->>'image_asset_id'=link.asset_id::text);
 end if;
 if p.status not in ('claimed','in_progress') or p.submitted_at is not null then raise exception '채팅등록: 현재 편집 가능한 프로젝트가 아닙니다'; end if;
 if p_revision is distinct from s.updated_at then raise exception '채팅등록: 씬이 변경되었습니다. 다시 확인해 주세요'; end if;
 if r.receipt->>'source_script_request_id' is not null then
  if s.metadata->>'scene_id' is distinct from s.metadata#>>'{ai_chat_source_scene,scene_id}'
  or coalesce(s.scene_text,'') is distinct from coalesce(s.metadata->>'ai_chat_source_scene_text','')
  or coalesce(s.metadata->>'visual_action','') is distinct from coalesce(s.metadata#>>'{ai_chat_source_scene,visual_action}','') then raise exception '채팅등록: 웹에서 씬 내용이 바뀌었습니다. 현재 내용으로 이미지를 다시 생성해 주세요'; end if;
 else
  if r.context->>'source_scene_revision' is null or (r.context->>'source_scene_revision')::timestamptz is distinct from s.updated_at then raise exception '채팅등록: 이미지 생성 후 웹 씬이 변경되었습니다'; end if;
 end if;
 if not p_replace and (nullif(s.metadata->>'image_asset_id','') is not null or nullif(s.metadata->>'image_url','') is not null or nullif(s.metadata->>'gcs_path','') is not null) then raise exception '채팅등록: 기존 이미지를 보관하고 새 이미지를 선택할지 확인해 주세요'; end if;
 select * into a from public.std_ai_chat_artifacts where request_id=r.id and attempt=r.attempt and owner_email=p_owner;
 if not found or a.id::text is distinct from r.progress#>>'{result,artifact_id}' or a.sha256 is distinct from r.progress#>>'{result,sha256}' then raise exception '채팅등록: 검증된 이미지 파일 연결이 다릅니다'; end if;
 asset:=gen_random_uuid();
 m:=jsonb_build_object('storage_provider','gcs','gcs_bucket',a.bucket,'gcs_path',a.object_path,'storage_bucket',a.bucket,'storage_path',a.object_path,
  'sha256',a.sha256,'ai_chat_request_id',r.id,'ai_chat_attempt',r.attempt,'ai_chat_artifact_id',a.id,'width',a.width,'height',a.height);
 insert into public.std_project_assets(id,project_id,scene_id,scene_number,asset_type,file_name,mime_type,file_size,status,metadata)
 values(asset,p.id,s.id,number,'image','ai-chat-'||r.id||'.png',a.mime_type,a.file_size,'assigned',m);
 -- Canonical image URL is generated from these trusted storage fields by the web read path.
 url:='/api/std/projects/'||p.id||'/assets/file?assetId='||asset;
 history:=coalesce(s.metadata->'ai_chat_image_history','[]'::jsonb);
 if s.metadata->>'image_asset_id' is not null then history:=history||jsonb_build_array(jsonb_build_object('asset_id',s.metadata->>'image_asset_id','at',clock_timestamp())); end if;
 update public.std_project_scenes set metadata=metadata||jsonb_build_object('image_asset_id',asset,'image_url',url,'storage_provider','gcs','gcs_bucket',a.bucket,'gcs_path',a.object_path,
  'cowork_image_asset',m,'ai_chat_image_history',history,'ai_chat_image_selection',jsonb_build_object('request_id',r.id,'attempt',r.attempt,'asset_id',asset,'sha256',a.sha256)),
  asset_status='ready',updated_at=clock_timestamp() where id=s.id;
 insert into public.std_ai_chat_image_links(request_id,attempt,owner_email,project_id,asset_id,artifact_id,scene_number,sha256)
 values(r.id,r.attempt,p_owner,p.id,asset,a.id,number,a.sha256);
 update public.std_projects set updated_at=clock_timestamp() where id=p.id;
 return jsonb_build_object('project_id',p.id,'scene_number',number,'asset_id',asset,'registered',true,'selected',true);
end $$;

drop function if exists public.std_ai_chat_deliver_project(text,uuid,integer,bigint,text,uuid);
create or replace function public.std_ai_chat_deliver_project(p_owner text,p_request uuid,p_attempt integer,p_job_revision bigint,p_sha text,p_preferred_image uuid default null,p_document jsonb default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_requests%rowtype; j public.script_worker_jobs%rowtype; p public.std_projects%rowtype; link public.std_ai_chat_project_links%rowtype;
 owner_id uuid; project uuid; topic bigint; script text; audible text; actual_text text; expected_text text; plan jsonb; structure jsonb; c jsonb; scene jsonb; original jsonb; settings jsonb; n int; images int:=0; image record; target public.std_project_scenes%rowtype;
begin
 select * into r from public.std_ai_chat_requests where id=p_request and owner_email=p_owner for update;
 if not found or r.mode<>'script_generate' or r.state<>'completed' or r.attempt<>p_attempt or r.progress#>>'{result,sha256}' is distinct from p_sha then raise exception '채팅등록: 완료된 대본 회차가 바뀌었습니다'; end if;
 select * into link from public.std_ai_chat_project_links where source_request_id=r.id and owner_email=p_owner;
 if found then
  perform 1 from public.std_projects where id=link.project_id and employee_email=p_owner and status not in ('canceled','cancelled');
  if not found then raise exception '채팅등록: 등록된 프로젝트를 열 수 없습니다'; end if;
  return jsonb_build_object('project_id',link.project_id,'registered',true,'existing',true);
 end if;
 select * into j from public.script_worker_jobs where id=r.progress#>>'{result,job_id}' for update;
 if not found or j.revision<>p_job_revision or j.status in ('queued','running','canceled','cancelled','failed','interrupted')
 or j.job_record->>'ai_chat_request_id' is distinct from r.id::text or j.job_record->>'ai_chat_owner' is distinct from p_owner then raise exception '채팅등록: 저장된 대본 작업이 바뀌었습니다'; end if;
 c:=j.candidate; settings:=j.request_data; script:=coalesce(c->>'action_script',c->>'script');
 if script is distinct from r.progress#>>'{result,script}' or nullif(btrim(script),'') is null then raise exception '채팅등록: 원본 대본이 생성 결과와 다릅니다'; end if;
 if jsonb_typeof(c#>'{structure,scenes}') is distinct from 'array' or jsonb_typeof(c#>'{manual_workflow,stages,0,output,scenes}') is distinct from 'array' then raise exception '채팅등록: 원본 씬 목록을 확인해 주세요'; end if;
 if jsonb_typeof(p_document->'subtitles') is distinct from 'array' or jsonb_typeof(p_document->'scene_durations') is distinct from 'array' then raise exception '채팅등록: 발화 전용 자막과 계획 시간표가 필요합니다'; end if;
 select string_agg(x->>'text',E'\n' order by si,bi) into audible from jsonb_array_elements(c#>'{manual_workflow,stages,0,output,scenes}') with ordinality ss(sc,si),jsonb_array_elements(sc->'spoken_blocks') with ordinality bb(x,bi);
 if regexp_replace(coalesce(p_document->>'script',''),'\s','','g') is distinct from regexp_replace(coalesce(audible,''),'\s','','g') then raise exception '채팅등록: 낭독 대본은 실제 발화만 포함해야 합니다'; end if;
 for original,n in select value,ordinality::integer from jsonb_array_elements(c#>'{manual_workflow,stages,0,output,scenes}') with ordinality loop
  select string_agg(b->>'text','' order by bi) into expected_text from jsonb_array_elements(original->'spoken_blocks') with ordinality bb(b,bi);
  select string_agg(b->>'text','' order by bi) into actual_text from jsonb_array_elements(p_document->'subtitles') with ordinality bb(b,bi) where (b->>'scene_number')::integer=n;
  if regexp_replace(coalesce(expected_text,''),'\s','','g') is distinct from regexp_replace(coalesce(actual_text,''),'\s','','g') then raise exception '채팅등록: 씬 자막 원문이 발화와 다릅니다'; end if;
 end loop;
 structure:=c->'structure'; n:=jsonb_array_length(structure->'scenes');
 if n<1 or n>1000 or n<>jsonb_array_length(c#>'{manual_workflow,stages,0,output,scenes}') then raise exception '채팅등록: 원본 씬 수가 다릅니다'; end if;
 select id into owner_id from public.profiles where lower(email)=p_owner;
 if owner_id is null then raise exception '채팅등록: 프로젝트 소유 계정을 찾지 못했습니다'; end if;
 select project_id,topic_id into project,topic from public.script_worker_web_links where job_id=j.id;
 if project is not null then
  select * into p from public.std_projects where id=project and employee_email=p_owner;
  if not found then raise exception '채팅등록: 기존 등록 프로젝트 소유권이 다릅니다'; end if;
  insert into public.std_ai_chat_project_links(source_request_id,owner_email,project_id,source_job_id,source_script_sha256) values(r.id,p_owner,p.id,j.id,p_sha);
  return jsonb_build_object('project_id',p.id,'registered',true,'existing',true);
 end if;
 select jsonb_agg(value||jsonb_build_object('duration_seconds',(p_document->'scene_durations'->>(ordinality::integer-1))::numeric,'timing_source','ai_chat_planned') order by ordinality) into plan from jsonb_array_elements(structure->'scenes') with ordinality;
 structure:=jsonb_set(structure,'{scenes}',plan);
 structure:=structure||jsonb_build_object('image_style',settings->>'image_style','script_style',settings->>'script_style','language',settings->>'language','required_video_scene_count',coalesce((settings->>'required_video_scene_count')::integer,0),
  'setting_country',settings->>'setting_country','era_region',settings->>'era_region');
 insert into public.topics_queue(topic,generated_title,category_id,language,status,assigned_at,assigned_employee_email,assigned_script_style,assigned_image_style,assigned_duration_minutes,recommended_duration_minutes,total_scenes,image_scenes,video_scenes,pregenerated_script,pregenerated_script_status,pregenerated_structure,pregenerated_structure_status,progress_payload)
 values(j.title,j.title,nullif(settings->>'category_id','')::integer,coalesce(settings->>'language','ko'),'assigned',clock_timestamp(),p_owner,settings->>'script_style',settings->>'image_style',(settings->>'duration_minutes')::integer,(settings->>'duration_minutes')::integer,n,n,0,script,'ready',structure,'ready',jsonb_build_object('source_script_job_id',j.id,'ai_chat_request_id',r.id)) returning id into topic;
 insert into public.std_projects(topic_queue_id,user_id,employee_email,title,category_id,language,status,assigned_duration_minutes,script_style,image_style,scene_ae_editing,source_payload,project_payload,progress_payload)
 values(topic,owner_id,p_owner,j.title,nullif(settings->>'category_id','')::bigint,coalesce(settings->>'language','ko'),'claimed',(settings->>'duration_minutes')::integer,settings->>'script_style',settings->>'image_style',true,
  jsonb_build_object('id',topic,'pregenerated_script',script,'pregenerated_structure',structure),
  jsonb_build_object('script',p_document->>'script','subtitles',p_document->'subtitles','subtitle_timing_source','ai_chat_planned','original_worker_script',script,'structure',structure,'source_script_job_id',j.id,'ai_chat_source_request_id',r.id,'required_video_scene_count',coalesce((settings->>'required_video_scene_count')::integer,0),'image_first_optional_video',coalesce((settings->>'required_video_scene_count')::integer,0)=0,'render_settings',jsonb_build_object('required_video_scene_count',coalesce((settings->>'required_video_scene_count')::integer,0),'image_layer_mode',settings->>'image_layer_mode','parallax_mode',settings->>'parallax_mode')),
  jsonb_build_object('scene_count',n,'script_worker_delivery',jsonb_build_object('job_id',j.id,'job_revision',j.revision,'prompts','{}'::jsonb,'fields','{}'::jsonb),'ai_chat_delivery',jsonb_build_object('source_request_id',r.id,'job_id',j.id,'source_script_sha256',p_sha))) returning id into project;
 for scene in select value from jsonb_array_elements(structure->'scenes') loop
  n:=(scene->>'scene_number')::integer;
  original:=c#>array['manual_workflow','stages','0','output','scenes',(n-1)::text];
  if n<1 or original->>'scene_id' is distinct from scene->>'scene_id' then raise exception '채팅등록: 씬 순서 연결이 다릅니다'; end if;
  insert into public.std_project_scenes(project_id,scene_number,scene_title,scene_text,image_prompt,video_prompt,metadata)
  values(project,n,coalesce(scene->>'title',scene->>'scene_title'),coalesce(scene->>'scene_text',''),coalesce(scene->>'image_prompt',''),coalesce(scene->>'video_prompt',''),scene||jsonb_build_object('ai_chat_source_scene',original,'ai_chat_source_scene_text',coalesce(scene->>'scene_text',''),'ai_chat_source_request_id',r.id));
 end loop;
 insert into public.std_ai_chat_project_links(source_request_id,owner_email,project_id,source_job_id,source_script_sha256) values(r.id,p_owner,project,j.id,p_sha);
 insert into public.script_worker_web_links(job_id,topic_id,project_id) values(j.id,topic,project);
 for image in
  select distinct on ((q.receipt->>'source_scene_number')::integer) q.id,q.attempt,(q.receipt->>'source_scene_number')::integer as number
  from public.std_ai_chat_requests q join public.std_ai_chat_artifacts a on a.request_id=q.id and a.attempt=q.attempt and a.owner_email=p_owner
  where q.owner_email=p_owner and q.mode='image_generate' and q.state='completed' and q.receipt->>'source_script_request_id'=r.id::text and q.receipt->>'source_script_sha256'=p_sha
  order by (q.receipt->>'source_scene_number')::integer,(q.id=p_preferred_image) desc nulls last,q.created_at desc,q.id
 loop
  select * into target from public.std_project_scenes where project_id=project and scene_number=image.number;
  if not found then raise exception '채팅등록: 이미지 대상 씬이 없습니다'; end if;
  perform public.std_ai_chat_attach_image(p_owner,image.id,image.attempt,project,target.updated_at,false); images:=images+1;
 end loop;
 return jsonb_build_object('project_id',project,'registered',true,'existing',false,'scene_count',jsonb_array_length(structure->'scenes'),'image_count',images);
end $$;
revoke all on function public.std_ai_chat_deliver_project(text,uuid,integer,bigint,text,uuid,jsonb),public.std_ai_chat_attach_image(text,uuid,integer,uuid,timestamptz,boolean) from public,anon,authenticated;
grant execute on function public.std_ai_chat_deliver_project(text,uuid,integer,bigint,text,uuid,jsonb),public.std_ai_chat_attach_image(text,uuid,integer,uuid,timestamptz,boolean) to service_role;
