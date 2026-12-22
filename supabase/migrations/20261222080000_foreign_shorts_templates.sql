-- Source-driven templates, explicit preview/final handoff and owner/channel styles.
alter table public.std_foreign_shorts_jobs add column if not exists phase text not null default 'final' check(phase in ('analysis','preview','final'));
alter table public.std_foreign_shorts_jobs add column if not exists recommendation jsonb not null default '{}';
alter table public.std_foreign_shorts_jobs add column if not exists artifacts jsonb not null default '[]';
alter table public.std_foreign_shorts_jobs drop constraint if exists std_foreign_shorts_jobs_state_check;
alter table public.std_foreign_shorts_jobs add constraint std_foreign_shorts_jobs_state_check check(state in ('queued','running','cancelling','cancelled','failed','completed','preview_ready'));
drop index if exists public.std_foreign_shorts_active_settings;
create unique index std_foreign_shorts_active_settings on public.std_foreign_shorts_jobs(owner_email,settings_hash) where state in ('queued','running','cancelling','preview_ready');
create table if not exists public.std_foreign_shorts_styles(
 owner_email text not null,channel_id text not null check(channel_id ~ '^UC[A-Za-z0-9_-]{22}$'),language text not null check(language in ('ko','ja')),
 channel_title text not null,style jsonb not null,revision integer not null default 1,updated_at timestamptz not null default now(),primary key(owner_email,channel_id,language)
);
alter table public.std_foreign_shorts_styles enable row level security;
revoke all on public.std_foreign_shorts_styles from public,anon,authenticated;
grant all on public.std_foreign_shorts_styles to service_role;
create or replace function public.std_foreign_shorts_checkpoint(p_id uuid,p_lease uuid,p_patch jsonb) returns jsonb
language plpgsql set search_path=public as $$
declare j public.std_foreign_shorts_jobs; desired text;
begin
 select * into j from public.std_foreign_shorts_jobs where id=p_id for update;
 if not found or p_lease is null or j.lease_token is distinct from p_lease or j.lease_until is null or j.lease_until<now() or j.state not in ('running','cancelling') then raise exception 'Foreign Shorts lease changed';end if;
 if length(p_patch::text)>400000 or exists(select 1 from jsonb_object_keys(p_patch) k where k not in ('state','stage','detail','sources','outputs','recommendation','artifacts')) then raise exception 'Invalid Foreign Shorts checkpoint';end if;
 desired:=coalesce(p_patch->>'state',j.state);
 if desired not in ('running','failed','cancelled','completed','preview_ready') then raise exception 'Invalid Foreign Shorts state';end if;
 if j.cancel_requested and desired<>'cancelled' then raise exception 'Foreign Shorts cancelled';end if;
 if p_patch ? 'stage' and p_patch->>'stage' not in ('discover','download','transcript','plan','voice','render','verify','done','analyze','preview') then raise exception 'Invalid Foreign Shorts stage';end if;
 if p_patch ? 'sources' and (jsonb_typeof(p_patch->'sources')<>'array' or jsonb_array_length(p_patch->'sources') not between 1 and 5) then raise exception 'Invalid source count';end if;
 if p_patch ? 'sources' and (exists(select 1 from jsonb_array_elements(p_patch->'sources') s where coalesce(s->>'id','') !~ '^[A-Za-z0-9_-]{11}$') or (select count(distinct s->>'id') from jsonb_array_elements(p_patch->'sources') s)<>jsonb_array_length(p_patch->'sources')) then raise exception 'Unique canonical source IDs required';end if;
 if p_patch ? 'sources' and jsonb_array_length(j.sources)>0 and j.sources is distinct from p_patch->'sources' then raise exception 'Frozen source selection changed';end if;
 if p_patch ? 'outputs' then
  if jsonb_typeof(p_patch->'outputs')<>'array' or jsonb_array_length(p_patch->'outputs')>5 then raise exception 'Invalid outputs';end if;
  if (select count(distinct o->>'video_id') from jsonb_array_elements(p_patch->'outputs') o)<>jsonb_array_length(p_patch->'outputs') then raise exception 'Duplicate final outputs';end if;
  if not ((p_patch->'outputs') @> j.outputs) then raise exception 'Preserve completed outputs';end if;
  if exists(select 1 from jsonb_array_elements(p_patch->'outputs') o where not exists(
   select 1 from public.std_foreign_shorts_items i join public.std_project_assets a on a.id=i.final_asset_id
   where i.job_id=j.id and i.video_id=o->>'video_id' and i.project_id=(o->>'project_id')::uuid and a.id=(o->>'asset_id')::uuid
   and a.metadata->>'sha256' ~ '^[a-f0-9]{64}$' and a.metadata->>'foreign_shorts_job'=j.id::text
  )) then raise exception 'Verified final output required';end if;
 end if;
 if desired='completed' and j.phase<>'analysis' and (jsonb_array_length(coalesce(p_patch->'outputs',j.outputs))=0 or jsonb_array_length(coalesce(p_patch->'outputs',j.outputs))<>jsonb_array_length(coalesce(p_patch->'sources',j.sources))) then raise exception 'All source outputs required';end if;
 if desired='completed' and j.phase<>'analysis' and exists(select 1 from jsonb_array_elements(coalesce(p_patch->'sources',j.sources)) s where not exists(select 1 from jsonb_array_elements(coalesce(p_patch->'outputs',j.outputs)) o where o->>'video_id'=s->>'id')) then raise exception 'Missing source result';end if;

 if p_patch ? 'recommendation' and (j.phase<>'analysis' or jsonb_typeof(p_patch->'recommendation')<>'object' or p_patch#>>'{recommendation,video_id}' is distinct from j.sources->0->>'id' or coalesce(p_patch#>>'{recommendation,source_sha256}','') !~ '^[a-f0-9]{64}$') then raise exception 'Source-bound recommendation required';end if;
 if p_patch ? 'artifacts' then
  if jsonb_typeof(p_patch->'artifacts')<>'array' or jsonb_array_length(p_patch->'artifacts')<>1 then raise exception 'One verified preview required';end if;
  if exists(select 1 from jsonb_array_elements(p_patch->'artifacts') a where a->>'video_id' is distinct from j.sources->0->>'id' or a->>'settings_hash' is distinct from j.settings_hash or coalesce(a->>'sha256','') !~ '^[a-f0-9]{64}$' or a->>'full_decode_passed' is distinct from 'true' or coalesce(a->>'source_sha256','') !~ '^[a-f0-9]{64}$' or a->>'kind' is distinct from 'style_preview' or coalesce(a->>'gcs_path','') not like 'foreign-shorts-previews/'||j.id::text||'/%') then raise exception 'Verified preview receipt required';end if;
 end if;
 if desired='completed' and j.phase='analysis' and (coalesce(p_patch->'recommendation',j.recommendation)->>'video_id' is distinct from j.sources->0->>'id' or jsonb_array_length(coalesce(p_patch->'artifacts',j.artifacts))<>1) then raise exception 'Analysis and source preview required';end if;
 if desired='preview_ready' and (j.phase<>'preview' or jsonb_array_length(coalesce(p_patch->'artifacts',j.artifacts))<>1) then raise exception 'Style preview required';end if;
 if desired='completed' and j.phase='preview' then raise exception 'Explicit final production required';end if;
 update public.std_foreign_shorts_jobs set state=desired,stage=coalesce(p_patch->>'stage',stage),detail=left(coalesce(p_patch->>'detail',detail),1000),
 recommendation=coalesce(p_patch->'recommendation',recommendation),artifacts=coalesce(p_patch->'artifacts',artifacts),sources=coalesce(p_patch->'sources',sources),outputs=coalesce(p_patch->'outputs',outputs),revision=revision+1,updated_at=now(),
 lease_token=case when desired in ('failed','cancelled','completed','preview_ready') then null else lease_token end,
 lease_until=case when desired in ('failed','cancelled','completed','preview_ready') then null else now()+interval '3 minutes' end
 where id=j.id returning * into j;return to_jsonb(j);
end $$;

create or replace function public.std_foreign_shorts_control(p_owner text,p_id uuid,p_revision integer,p_action text) returns boolean
language plpgsql set search_path=public as $$
declare j public.std_foreign_shorts_jobs;
begin
 select * into j from public.std_foreign_shorts_jobs where id=p_id and owner_email=p_owner for update;
 if not found or j.revision<>p_revision then return false;end if;
 if p_action='cancel' and j.state in ('queued','running','preview_ready') then
  update public.std_foreign_shorts_jobs set cancel_requested=true,state=case when j.state in ('queued','preview_ready') then 'cancelled' else 'cancelling' end,revision=revision+1,updated_at=now() where id=j.id;return true;
 elsif p_action='retry' and j.state='failed' then
  update public.std_foreign_shorts_jobs set state='queued',detail='저장된 원본·녹음을 보존해 재시도 대기',lease_token=null,lease_until=null,revision=revision+1,updated_at=now() where id=j.id;return true;
 end if;return false;
end $$;

create or replace function public.std_foreign_shorts_register(p_id uuid,p_lease uuid,p_video text,p_source_hash text,p_script_hash text,p_document jsonb) returns uuid
language plpgsql set search_path=public as $$
declare j public.std_foreign_shorts_jobs; item public.std_foreign_shorts_items; owner_id uuid; project uuid; scene jsonb; n integer:=0;
begin
 select * into j from public.std_foreign_shorts_jobs where id=p_id for update;
 if not found or p_lease is null or j.lease_token is distinct from p_lease or j.lease_until is null or j.lease_until<now() or j.state<>'running' or j.cancel_requested or j.phase='analysis' then raise exception 'Foreign Shorts stopped';end if;
 if p_video !~ '^[A-Za-z0-9_-]{11}$' or p_source_hash !~ '^[a-f0-9]{64}$' or p_script_hash !~ '^[a-f0-9]{64}$' or length(p_document::text)>300000 then raise exception 'Invalid source document';end if;
 if not exists(select 1 from jsonb_array_elements(j.sources) s where s->>'id'=p_video) then raise exception 'Source not in this job';end if;
 select * into item from public.std_foreign_shorts_items where job_id=j.id and video_id=p_video;
 if found then
  if item.source_hash<>p_source_hash or item.script_hash<>p_script_hash or (j.settings->>'contract'='foreign_shorts/v2' and item.plan is distinct from p_document) then raise exception 'Frozen source or script changed';end if;
  return item.project_id;
 end if;
 if coalesce(jsonb_array_length(p_document#>'{structure,scenes}'),0) not between 1 and 30 or jsonb_typeof(p_document->'subtitles') is distinct from 'array' or jsonb_array_length(p_document->'subtitles')<>jsonb_array_length(p_document#>'{structure,scenes}') or coalesce(p_document->>'script','')='' or p_script_hash<>encode(sha256(convert_to(p_document->>'script','UTF8')),'hex') then raise exception 'Invalid source scenes or script hash';end if;
 select id into owner_id from public.profiles where lower(email)=j.owner_email limit 1;
 if owner_id is null then raise exception 'Owned production profile required';end if;
 insert into public.std_projects(user_id,employee_email,title,language,status,assigned_duration_minutes,script_style,image_style,scene_ae_editing,source_payload,project_payload,progress_payload)
 values(owner_id,j.owner_email,left(p_document->>'title',200),j.settings->>'language','in_progress',ceil((j.settings->>'target_seconds')::numeric/60),'story','source_video',true,
 jsonb_build_object('foreign_shorts_job',j.id,'source_video_id',p_video,'source_sha256',p_source_hash),
 p_document||jsonb_build_object('foreign_shorts',jsonb_build_object('job_id',j.id,'source_video_id',p_video,'source_sha256',p_source_hash,'script_sha256',p_script_hash,'settings_hash',j.settings_hash)),
 jsonb_build_object('foreign_shorts_job',j.id,'scene_count',jsonb_array_length(p_document#>'{structure,scenes}'))) returning id into project;
 for scene in select value from jsonb_array_elements(p_document#>'{structure,scenes}') loop
  n:=n+1;
  insert into public.std_project_scenes(project_id,scene_number,scene_title,scene_text,metadata) values(project,n,left(scene->>'title',200),scene->>'scene_text',scene||jsonb_build_object('foreign_shorts_job',j.id));
 end loop;
 insert into public.std_foreign_shorts_items(job_id,video_id,project_id,source_hash,script_hash,plan) values(j.id,p_video,project,p_source_hash,p_script_hash,p_document);
 return project;
end $$;

create or replace function public.std_foreign_shorts_commit(p_id uuid,p_lease uuid,p_video text,p_project_revision timestamptz,p_asset jsonb) returns boolean
language plpgsql set search_path=public as $$
declare j public.std_foreign_shorts_jobs;i public.std_foreign_shorts_items;p public.std_projects;a uuid;
begin
 select * into j from public.std_foreign_shorts_jobs where id=p_id for update;
 if not found or p_lease is null or j.lease_token is distinct from p_lease or j.lease_until is null or j.lease_until<now() or j.state<>'running' or j.cancel_requested or j.phase<>'final' then return false;end if;
 select * into i from public.std_foreign_shorts_items where job_id=j.id and video_id=p_video for update;
 if not found then return false;end if;
 select * into p from public.std_projects where id=i.project_id and employee_email=j.owner_email for update;
 if not found or p.updated_at<>p_project_revision or p.submitted_at is not null or p.status not in ('claimed','in_progress') then return false;end if;
 if p_asset->>'asset_type' is distinct from 'video' or p_asset->>'mime_type' is distinct from 'video/mp4' or coalesce((p_asset->>'file_size')::bigint,0)<256 or p_asset#>>'{metadata,foreign_shorts_job}' is distinct from j.id::text
 or p_asset#>>'{metadata,source_sha256}' is distinct from i.source_hash or p_asset#>>'{metadata,script_sha256}' is distinct from i.script_hash or coalesce(p_asset#>>'{metadata,sha256}','') !~ '^[a-f0-9]{64}$'
 or p_asset#>>'{metadata,full_decode_passed}' is distinct from 'true'
 or (case when j.settings->>'contract'='foreign_shorts/v2' and j.settings->>'narration'='off' then
  p_asset#>>'{metadata,narration}' is distinct from 'off' or p_asset#>>'{metadata,audio_sha256}' is not null or coalesce(p_asset#>>'{metadata,expected_audio_sha256}','') !~ '^[a-f0-9]{64}$'
 else coalesce(p_asset#>>'{metadata,audio_sha256}','') !~ '^[a-f0-9]{64}$' or p_asset#>>'{metadata,audio_sha256}' is distinct from (select metadata->>'sha256' from public.std_project_assets where project_id=p.id and id=nullif(p.progress_payload->>'tts_asset_id','')::uuid) end) then raise exception 'Verified source and audio required';end if;
 a:=(p_asset->>'id')::uuid;
 insert into public.std_project_assets(id,project_id,asset_type,status,file_name,mime_type,file_size,metadata)
 values(a,p.id,'video','uploaded',p_asset->>'file_name','video/mp4',(p_asset->>'file_size')::bigint,p_asset->'metadata') on conflict(id) do nothing;
 if not exists(select 1 from public.std_project_assets where id=a and project_id=p.id and metadata->>'sha256'=p_asset#>>'{metadata,sha256}') then raise exception 'Final asset changed';end if;
 update public.std_foreign_shorts_items set final_asset_id=a where job_id=j.id and video_id=p_video;
 update public.std_projects set progress_payload=coalesce(progress_payload,'{}')||jsonb_build_object('foreign_shorts_final_asset_id',a,'foreign_shorts_final_sha256',p_asset#>>'{metadata,sha256}'),updated_at=clock_timestamp() where id=p.id;
 return true;
end $$;
create or replace function public.std_foreign_shorts_produce(p_owner text,p_id uuid,p_revision integer,p_hash text) returns boolean
language plpgsql set search_path=public as $$
begin
 update public.std_foreign_shorts_jobs set phase='final',state='queued',detail='확인한 스타일로 최종 제작 대기',revision=revision+1,updated_at=clock_timestamp()
 where id=p_id and owner_email=p_owner and revision=p_revision and settings_hash=p_hash and state='preview_ready' and phase='preview' and not cancel_requested
 and jsonb_array_length(artifacts)=1 and artifacts->0->>'settings_hash'=settings_hash;
 return found;
end $$;
create or replace function public.std_foreign_shorts_save_style(p_owner text,p_job uuid,p_language text,p_style jsonb,p_revision integer) returns jsonb
language plpgsql set search_path=public as $$
declare j public.std_foreign_shorts_jobs;s public.std_foreign_shorts_styles;c text;
begin
 select * into j from public.std_foreign_shorts_jobs where id=p_job and owner_email=p_owner and phase='analysis' and state='completed';
 if not found then return null;end if;c:=j.recommendation->>'channel_id';
 if coalesce(c,'') !~ '^UC[A-Za-z0-9_-]{22}$' or p_language not in ('ko','ja') or jsonb_typeof(p_style)<>'object' or length(p_style::text)>4000 then return null;end if;
 if p_revision=0 then
  insert into public.std_foreign_shorts_styles(owner_email,channel_id,language,channel_title,style) values(p_owner,c,p_language,left(coalesce(j.recommendation->>'channel_title',c),200),p_style) on conflict do nothing returning * into s;
 else
  update public.std_foreign_shorts_styles set style=p_style,revision=revision+1,updated_at=clock_timestamp() where owner_email=p_owner and channel_id=c and language=p_language and revision=p_revision returning * into s;
 end if;
 if s.owner_email is null then return null;end if;return to_jsonb(s)-'owner_email';
end $$;
revoke all on function public.std_foreign_shorts_produce(text,uuid,integer,text),public.std_foreign_shorts_save_style(text,uuid,text,jsonb,integer) from public,anon,authenticated;
grant execute on function public.std_foreign_shorts_produce(text,uuid,integer,text),public.std_foreign_shorts_save_style(text,uuid,text,jsonb,integer) to service_role;
notify pgrst,'reload schema';
