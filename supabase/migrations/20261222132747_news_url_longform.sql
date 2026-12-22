-- Independent queue; all browser access goes through authenticated owner-scoped routes.
create table public.std_news_longform_jobs (
 id uuid primary key, owner_email text not null, settings jsonb not null,
 settings_hash text not null check(settings_hash ~ '^[a-f0-9]{64}$'),
 state text not null default 'queued' check(state in ('queued','running','cancelling','cancelled','failed','completed')),
 stage text not null default 'research', detail text not null default '뉴스 기사 원문 확인 대기', revision integer not null default 1,
 cancel_requested boolean not null default false, sources jsonb not null default '[]', plan jsonb,
 project_id uuid references public.std_projects(id), document jsonb, evidence_hash text,
 output jsonb, quality_notes jsonb not null default '[]',
 lease_token uuid, lease_until timestamptz, worker_id text,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(jsonb_typeof(sources)='array' and jsonb_array_length(sources)<=5),
 check(jsonb_typeof(quality_notes)='array'),
 check(coalesce(settings->>'contract'='news_longform/v1' and settings#>>'{output_format,aspect_ratio}'='16:9' and settings#>>'{output_format,mode}'='longform' and settings->>'visual_mode'='graphics' and settings->>'publish'='save_only',false))
);
create unique index std_news_longform_active on public.std_news_longform_jobs(owner_email,settings_hash) where state in ('queued','running','cancelling');
create index std_news_longform_owner on public.std_news_longform_jobs(owner_email,created_at desc);
create index std_news_longform_pending on public.std_news_longform_jobs(created_at) where state in ('queued','running','cancelling');
alter table public.std_news_longform_jobs enable row level security;
revoke all on public.std_news_longform_jobs from public,anon,authenticated;
grant all on public.std_news_longform_jobs to service_role;

create function public.std_news_longform_claim(p_worker text,p_id uuid default null) returns jsonb
language plpgsql set search_path=public as $$
declare j public.std_news_longform_jobs;
begin
 select * into j from public.std_news_longform_jobs where (p_id is null or id=p_id) and state in ('queued','running','cancelling') and (lease_until is null or lease_until<now()) order by created_at for update skip locked limit 1;
 if not found then return null;end if;
 if j.cancel_requested then update public.std_news_longform_jobs set state='cancelled',lease_token=null,lease_until=null,revision=revision+1,updated_at=now() where id=j.id;return null;end if;
 update public.std_news_longform_jobs set state='running',worker_id=left(p_worker,120),lease_token=gen_random_uuid(),lease_until=now()+interval '3 minutes',revision=revision+1,updated_at=now() where id=j.id returning * into j;
 return to_jsonb(j);
end $$;
create function public.std_news_longform_heartbeat(p_id uuid,p_lease uuid) returns boolean
language plpgsql set search_path=public as $$
begin
 update public.std_news_longform_jobs set lease_until=now()+interval '3 minutes' where id=p_id and p_lease is not null and lease_token=p_lease and lease_until>now() and state='running' and not cancel_requested;return found;
end $$;
create function public.std_news_longform_checkpoint(p_id uuid,p_lease uuid,p_patch jsonb) returns jsonb
language plpgsql set search_path=public as $$
declare j public.std_news_longform_jobs;desired text;
begin
 select * into j from public.std_news_longform_jobs where id=p_id for update;
 if not found or p_lease is null or j.lease_token is distinct from p_lease or j.lease_until is null or j.lease_until<now() or j.state not in ('running','cancelling') then raise exception 'News Longform lease changed';end if;
 desired:=coalesce(p_patch->>'state',j.state);
 if desired not in ('running','failed','cancelled') or j.cancel_requested and desired<>'cancelled' then raise exception 'News Longform stopped';end if;
 if length(p_patch::text)>1500000 then raise exception 'Checkpoint too large';end if;
 if j.project_id is not null and (p_patch ? 'sources' or p_patch ? 'plan') then raise exception 'Registered evidence is frozen';end if;
 update public.std_news_longform_jobs set state=desired,stage=coalesce(p_patch->>'stage',stage),detail=left(coalesce(p_patch->>'detail',detail),1000),
 sources=coalesce(p_patch->'sources',sources),plan=coalesce(p_patch->'plan',plan),quality_notes=coalesce(p_patch->'quality_notes',quality_notes),
 lease_token=case when desired in ('failed','cancelled') then null else lease_token end,lease_until=case when desired in ('failed','cancelled') then null else now()+interval '3 minutes' end,
 revision=revision+1,updated_at=now() where id=j.id returning * into j;return to_jsonb(j);
end $$;
create function public.std_news_longform_control(p_owner text,p_id uuid,p_revision integer,p_action text) returns boolean
language plpgsql set search_path=public as $$
declare j public.std_news_longform_jobs;
begin
 select * into j from public.std_news_longform_jobs where id=p_id and owner_email=p_owner for update;
 if not found or j.revision<>p_revision then return false;end if;
 if p_action='cancel' and j.state in ('queued','running') then
  update public.std_news_longform_jobs set cancel_requested=true,state=case when j.state='queued' then 'cancelled' else 'cancelling' end,revision=revision+1,updated_at=now() where id=j.id;return true;
 elsif p_action='retry' and j.state='failed' then
  update public.std_news_longform_jobs set state='queued',detail='보관 자료·대본·녹음을 보존해 재시도 대기',lease_token=null,lease_until=null,revision=revision+1,updated_at=now() where id=j.id;return true;
 end if;return false;
end $$;
create function public.std_news_longform_register(p_id uuid,p_lease uuid,p_evidence text,p_document jsonb) returns uuid
language plpgsql set search_path=public as $$
declare j public.std_news_longform_jobs;owner_id uuid;project uuid;scene jsonb;n integer:=0;
begin
 select * into j from public.std_news_longform_jobs where id=p_id for update;
 if not found or p_lease is null or j.lease_token is distinct from p_lease or j.lease_until is null or j.lease_until<now() or j.state<>'running' or j.cancel_requested then raise exception 'News Longform stopped';end if;
 if p_evidence !~ '^[a-f0-9]{64}$' or length(p_document::text)>1500000 or j.plan is null or jsonb_array_length(j.sources)<1 or coalesce(jsonb_array_length(p_document#>'{structure,scenes}'),0) not between 6 and 180 or coalesce(p_document->>'script','')='' then raise exception 'Grounded news document required';end if;
 if j.project_id is not null then
  if j.evidence_hash<>p_evidence or j.document is distinct from p_document then raise exception 'Frozen news document changed';end if;return j.project_id;
 end if;
 select id into owner_id from public.profiles where lower(email)=j.owner_email limit 1;
 if owner_id is null then raise exception 'Owned production profile required';end if;
 insert into public.std_projects(user_id,employee_email,title,language,status,assigned_duration_minutes,script_style,image_style,scene_ae_editing,source_payload,project_payload,progress_payload)
 values(owner_id,j.owner_email,left(p_document->>'title',200),j.settings->>'language','in_progress',ceil((j.settings->>'target_seconds')::numeric/60),'documentary','public_news_graphics',true,
 jsonb_build_object('news_longform_job',j.id,'evidence_sha256',p_evidence),p_document,jsonb_build_object('news_longform_job',j.id,'scene_count',jsonb_array_length(p_document#>'{structure,scenes}'))) returning id into project;
 for scene in select value from jsonb_array_elements(p_document#>'{structure,scenes}') loop
  n:=n+1;insert into public.std_project_scenes(project_id,scene_number,scene_title,scene_text,metadata) values(project,n,left(scene->>'title',200),scene->>'scene_text',scene||jsonb_build_object('news_longform_job',j.id));
 end loop;
 update public.std_news_longform_jobs set project_id=project,document=p_document,evidence_hash=p_evidence,revision=revision+1,updated_at=now() where id=j.id;return project;
end $$;
create function public.std_news_longform_commit(p_id uuid,p_lease uuid,p_project_revision timestamptz,p_asset jsonb,p_output jsonb) returns boolean
language plpgsql set search_path=public as $$
declare j public.std_news_longform_jobs;p public.std_projects;a uuid;
begin
 select * into j from public.std_news_longform_jobs where id=p_id for update;
 if not found or p_lease is null or j.lease_token is distinct from p_lease or j.lease_until is null or j.lease_until<now() or j.state<>'running' or j.cancel_requested then return false;end if;
 select * into p from public.std_projects where id=j.project_id and employee_email=j.owner_email for update;
 if not found or p.updated_at<>p_project_revision or p.submitted_at is not null or p.status not in ('claimed','in_progress') then return false;end if;
 if p_asset->>'asset_type' is distinct from 'video' or p_asset->>'mime_type' is distinct from 'video/mp4' or coalesce((p_asset->>'file_size')::bigint,0)<256
 or p_asset#>>'{metadata,news_longform_job}' is distinct from j.id::text or p_asset#>>'{metadata,evidence_sha256}' is distinct from j.evidence_hash
 or coalesce(p_asset#>>'{metadata,sha256}','') !~ '^[a-f0-9]{64}$' or p_asset#>>'{metadata,full_decode_passed}' is distinct from 'true'
 or p_asset#>>'{metadata,width}' is distinct from '1920' or p_asset#>>'{metadata,height}' is distinct from '1080'
 or p_asset#>>'{metadata,audio_sha256}' is distinct from (select metadata->>'sha256' from public.std_project_assets where project_id=p.id and id=nullif(p.progress_payload->>'tts_asset_id','')::uuid)
 or coalesce(p_asset#>>'{metadata,audio_sha256}','') !~ '^[a-f0-9]{64}$' then raise exception 'Verified news output and selected audio required';end if;
 a:=(p_asset->>'id')::uuid;
 if p_output->>'asset_id' is distinct from a::text or p_output->>'project_id' is distinct from p.id::text then raise exception 'Output identity mismatch';end if;
 insert into public.std_project_assets(id,project_id,asset_type,status,file_name,mime_type,file_size,metadata) values(a,p.id,'video','uploaded',p_asset->>'file_name','video/mp4',(p_asset->>'file_size')::bigint,p_asset->'metadata') on conflict(id) do nothing;
 if not exists(select 1 from public.std_project_assets where id=a and project_id=p.id and metadata->>'sha256'=p_asset#>>'{metadata,sha256}') then raise exception 'Final asset changed';end if;
 update public.std_projects set progress_payload=coalesce(progress_payload,'{}')||jsonb_build_object('news_longform_final_asset_id',a,'news_longform_final_sha256',p_asset#>>'{metadata,sha256}'),updated_at=clock_timestamp() where id=p.id;
 update public.std_news_longform_jobs set state='completed',stage='done',detail='뉴스 롱폼 완성 · 최종 MP4 저장',output=p_output,quality_notes=coalesce(p_asset#>'{metadata,review,quality_notes}','[]'),lease_token=null,lease_until=null,revision=revision+1,updated_at=now() where id=j.id;return true;
end $$;
revoke all on function public.std_news_longform_claim(text,uuid),public.std_news_longform_heartbeat(uuid,uuid),public.std_news_longform_checkpoint(uuid,uuid,jsonb),public.std_news_longform_control(text,uuid,integer,text),public.std_news_longform_register(uuid,uuid,text,jsonb),public.std_news_longform_commit(uuid,uuid,timestamptz,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.std_news_longform_claim(text,uuid),public.std_news_longform_heartbeat(uuid,uuid),public.std_news_longform_checkpoint(uuid,uuid,jsonb),public.std_news_longform_control(text,uuid,integer,text),public.std_news_longform_register(uuid,uuid,text,jsonb),public.std_news_longform_commit(uuid,uuid,timestamptz,jsonb,jsonb) to service_role;
notify pgrst,'reload schema';
